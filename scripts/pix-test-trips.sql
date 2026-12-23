-- Run only for the isolated, invited Sandbox checkout. Stable ride IDs prevent repeats.
insert into public.pix_trips(ride,account,customer,label,fare,fee)
select t.ride::uuid,p.account,p.customer,t.label,round(t.meters*200::numeric/1000),100
from public.pix_sandbox p cross join (values
 ('ac000000-0000-4000-8000-000000000081','UFRN → Midway Mall · 5,1 km',5100),
 ('ac000000-0000-4000-8000-000000000082','Neópolis → Tirol · 7,3 km',7300)
) t(ride,label,meters) where p.account is not null
on conflict(ride) do nothing;
