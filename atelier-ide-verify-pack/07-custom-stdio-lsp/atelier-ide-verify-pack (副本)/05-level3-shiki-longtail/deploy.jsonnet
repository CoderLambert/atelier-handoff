// Level 3 Shiki Long-Tail: Jsonnet
local env = 'staging';
{
  service: 'atelier-' + env,
  replicas: if env == 'prod' then 3 else 1,
}
