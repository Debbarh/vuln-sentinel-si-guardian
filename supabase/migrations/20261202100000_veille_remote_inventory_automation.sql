-- Optional remote scheduling flag. Legacy policies are unchanged; local standing consent is still required.
-- No credentials, default activation, new table or new permission. Existing service mandates reuse this validator.
create or replace function app_private.watch_automation_policy_validate(config jsonb)returns jsonb
language plpgsql stable set search_path=''as $$
begin
 if config is null or pg_column_size(config)>4096 or jsonb_typeof(config)<>'object'
 or config-array['enabled','glpi','network','remote','transmit','interval_minutes','timezone','start_minute','end_minute']<>'{}'::jsonb
 or not(config?&array['enabled','glpi','network','transmit','interval_minutes','timezone','start_minute','end_minute'])
 or jsonb_typeof(config->'enabled')<>'boolean' or jsonb_typeof(config->'glpi')<>'boolean'
 or(config?'remote'and jsonb_typeof(config->'remote')is distinct from'boolean')
 or jsonb_typeof(config->'network')<>'boolean' or jsonb_typeof(config->'transmit')<>'boolean'
 or jsonb_typeof(config->'interval_minutes')<>'number' or (config->>'interval_minutes')!~'^[0-9]{2,5}$'
 or (config->>'interval_minutes')::int not between 60 and 10080
 or jsonb_typeof(config->'start_minute')<>'number' or (config->>'start_minute')!~'^[0-9]{1,4}$' or (config->>'start_minute')::int not between 0 and 1439
 or jsonb_typeof(config->'end_minute')<>'number' or (config->>'end_minute')!~'^[0-9]{1,4}$' or (config->>'end_minute')::int not between 1 and 1440
 or (config->>'start_minute')::int >=(config->>'end_minute')::int
 or jsonb_typeof(config->'timezone')<>'string' or not exists(select 1 from pg_catalog.pg_timezone_names where name=config->>'timezone')
 or (config->'enabled'='true'::jsonb and config->'glpi'='false'::jsonb and config->'network'='false'::jsonb and coalesce(config->'remote','false'::jsonb)='false'::jsonb)
 then raise exception using errcode='22023',message='collector.invalid';end if;
 return config;
end $$;
