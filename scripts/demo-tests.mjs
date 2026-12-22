import {readFileSync} from "node:fs";
const read = name => readFileSync('supabase/tests/'+name+'.sql','utf8');
const base = read('connected_demo');
if (base.split('\nrollback;').length !== 2) throw new Error('Missing rollback');
process.stdout.write(base.replace('\nrollback;', () =>
  '\n'+read('complete_journeys')+'\n'+read('account_deletion')+'\nrollback;'));
