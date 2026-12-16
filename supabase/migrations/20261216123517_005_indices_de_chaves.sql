-- índice para cada chave estrangeira ainda sem cobertura
do $$
declare f record;
begin
  for f in
    select c.conrelid::regclass as tbl, c.conname,
           string_agg(quote_ident(a.attname), ',' order by k.ord) as cols
    from pg_constraint c
    cross join lateral unnest(c.conkey) with ordinality k(attnum, ord)
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
    where c.contype = 'f' and c.connamespace = 'public'::regnamespace
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indpred is null
        and (string_to_array(i.indkey::text, ' ')::int2[])[1:cardinality(c.conkey)] @> c.conkey)
    group by c.conrelid, c.conname
  loop
    execute format('create index %I on %s (%s)', left(f.conname, 59) || '_idx', f.tbl, f.cols);
  end loop;
end $$;
