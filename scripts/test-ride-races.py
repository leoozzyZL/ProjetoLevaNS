"""Use only in the disposable database restored by GitHub Actions."""
import json
import os
from pathlib import Path
import subprocess
import time

if os.getenv("CI") != "true" or os.getenv("PGHOST") != "localhost":
    raise SystemExit("Requires isolated CI PostgreSQL")

PSQL = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-d", "restore_check"]

def sql(statement):
    return subprocess.check_output(PSQL + ["-c", statement], text=True, timeout=15).strip()

def command(actor, action, target, key):
    return f"""begin; set local role authenticated;
      select fixture_as({actor});
      select public.natal_trip('{action}',{target},fixture_id({key}));
      commit;"""

def race(row, commands):
    # Hold the target row until both independent transactions actually contend.
    lock = subprocess.Popen(PSQL, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    workers = []
    try:
        lock.stdin.write(f"begin; select 1 from leva_private.{row} for update;\n\\echo ready\n")
        lock.stdin.flush()
        if lock.stdout.readline().strip() != "1" or lock.stdout.readline().strip() != "ready":
            raise RuntimeError("fixture row missing")
        for cmd in commands:
            workers.append(subprocess.Popen(PSQL + ["-c",cmd], text=True,
                env={**os.environ, "PGAPPNAME":"ride-race"},
                stdout=subprocess.PIPE, stderr=subprocess.PIPE))
        for _ in range(100):
            if sql("select count(*) from pg_stat_activity where application_name='ride-race' and wait_event_type='Lock'") == '2':
                break
            time.sleep(0.05)
        else:
            raise RuntimeError("Both workers must be waiting for locks")
        lock.communicate("commit;\n", timeout=10)
        results = []
        for w in workers:
            out,err = w.communicate(timeout=10)
            results.append((w.returncode, out.strip(), err))
        return results
    finally:
        for process in [lock]+workers:
            if process.poll() is None:
                process.kill()
                process.wait()

def one_winner(results,reason):
    wins = [json.loads(out) for rc,out,_ in results if rc == 0]
    failures = [err for rc,_,err in results if rc != 0]
    assert len(wins)==len(failures)==1 and reason in failures[0], results
    return wins[0]

sql(Path('scripts/ride-fixture.sql').read_text())
sql('update leva_private.ride_gate set accepting=true')
member = "ride_members where account=fixture_id(1)"
retry = command(1,'request','fixture_id(11)',201)
replies = race(member,[retry,retry])
assert all(rc==0 for rc,_,_ in replies) and replies[0][1]==replies[1][1],replies
assert sql("select count(*) from leva_private.ride_events")=='1'
first = json.loads(replies[0][1])['ride']
sql(command(1,'cancel',f"'{first}'",202))
print("Repeated operation returned one receipt")

second = one_winner(race(member,[command(1,'request','fixture_id(13)',203),
    command(1,'request','fixture_id(15)',204)]),'already active')['ride']
print("One passenger, two quotes: only one active trip")
sql(f"""insert into leva_private.ride_offers(ride,driver,expires_at)
  select '{second}',fixture_id(i),now()+interval '1 hour' from generate_series(3,4)i""")
offers = lambda i: command(i,'accept',f"'{second}'",210+i)
one_winner(race(f"rides where id='{second}'",[offers(3),offers(4)]),'offer unavailable')
assert sql("select count(*) from leva_private.ride_events where action='accept'")=='1'
print("Two drivers, one ride: only one winner")
sql(command(1,'cancel',f"'{second}'",220))
# Use the one unused quote for the first passenger.
available = sql("select id from leva_private.ride_quotes where id in(fixture_id(13),fixture_id(15)) and id not in (select quote from leva_private.rides)")
a = json.loads(sql(command(1,'request',f"'{available}'",221)))['ride']
b = json.loads(sql(command(2,'request','fixture_id(12)',222)))['ride']
sql("""insert into leva_private.ride_offers(ride,driver,expires_at)
  select id,fixture_id(5),now()+interval '1 hour' from leva_private.rides where phase='requested'""")
one_winner(race("ride_members where account=fixture_id(5)", [
    command(5,'accept',f"'{a}'",223),command(5,'accept',f"'{b}'",224)]),'already active')
assert sql("select count(*) from leva_private.rides where driver=fixture_id(5) and phase='accepted'")=='1'
assert sql("select count(*) from leva_private.rides where phase='requested'")=='1'
print("One driver, two offers: only one accepted")

# Only synthetic data, no provider or external payments.
trip = sql("select id from leva_private.rides where phase='accepted'")
sql(f"""update leva_private.rides set phase='underway' where id='{trip}';
 update leva_private.rides set phase='completed' where id='{trip}';
 update leva_private.payment_gate set accepting=true""")
bill = f"ride_bills where ride='{trip}'"
reservations = race(bill, [f"select leva_private.reserve_charge('{trip}','test')"] * 2)
assert all(rc == 0 for rc, _, _ in reservations), reservations
responses = [json.loads(out) for _, out, _ in reservations]
assert sum(r['dispatch'] for r in responses) == 1
token = responses[0]['key']
assert responses[1]['key'] == token
sql("update leva_private.payment_gate set accepting=false")
for kind in ('capture', 'refund'):
    results = race(bill, [
        f"select leva_private.record_payment('{token}','test','{kind}-{i}','x','{kind}',1334,'BRL')"
        for i in range(2)])
    assert all(rc == 0 for rc, _, _ in results), results
    assert sorted(out for _, out, _ in results) == ['f','t'], results
assert sql("select count(*) from leva_private.payment_ledger") == '2'
assert sql("select sum(amount) from leva_private.payment_ledger") == '0'
print("One dispatch, one capture, one full reversal under contention")

# Both sessions try to consume the last slot in the same account window.
consume = "select leva_private.count_action(fixture_id(2),'join',3)"
sql(consume)
sql(consume)
results = race("action_limits where account=fixture_id(2) and scope='join'", [consume, consume])
assert sum(rc == 0 for rc, _, _ in results) == 1, results
assert sum('action limit reached' in err for _, _, err in results) == 1, results
assert sql("select hits from leva_private.action_limits where account=fixture_id(2) and scope='join'") == '3'
print("Last action slot consumed only once")

# Different accounts contend for the last shared slot.
sql("update leva_private.launch_budgets set hits=0,max_hits=1,started=now() where scope='join'")
sql("update leva_private.action_limits set started=now()-interval '2 minutes' where scope='join'")
results = race("launch_budgets where scope='join'", [
    f"select leva_private.count_action(fixture_id({actor}),'join',3)" for actor in [1,2]])
assert sum(rc == 0 for rc, _, _ in results) == 1, results
assert sum('shared action limit reached' in err for _, _, err in results) == 1, results
assert sql("select hits from leva_private.launch_budgets where scope='join'") == '1'
print("Different accounts share the last slot safely")

# Two browser tabs requesting the same available Sandbox balance.
sql("""insert into leva_private.pix_wallets(id,account) values(fixture_id(5),fixture_id(5));
 insert into public.pix_trips(ride,account,customer,label,fare,fee,phase,payment)
 values(fixture_id(310),fixture_id(1),'cus_fixture','Test',1020,100,'pending','pay_fixture');
 insert into leva_private.pix_splits(ride,wallet,commission) values(fixture_id(310),fixture_id(5),31);
 update public.pix_trips set phase='received',received_at=now() where ride=fixture_id(310);""")
results=race("pix_wallets where account=fixture_id(5)",[
    f"""begin;set local role authenticated;select fixture_as(5);
    select public.natal_pix_wallet(fixture_id({key}),989)->>'outcome';commit;"""
    for key in [311,312]])
assert all(rc==0 for rc,_,_ in results),results
assert sorted(out for _,out,_ in results)==["changed","posted"],results
assert sql("select sum(cents) from leva_private.pix_entries where wallet=fixture_id(5)")=="0"
print("Two concurrent Sandbox withdrawals, exactly one debit")
