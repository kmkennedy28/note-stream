-- TEST ONLY. Explicit opt-in when pgvector binaries are unavailable offline.
-- This validates SQL control flow and permissions, not pgvector itself.
-- Never run on a persistent database. The production migration does not use it.
create schema extensions;
create domain extensions.vector as text;
create function extensions.vector_values(v extensions.vector) returns double precision[]
language sql immutable strict as $$
  select string_to_array(trim(both '[]' from v::text), ',')::double precision[];
$$;
create function extensions.vector_dims(v extensions.vector) returns integer
language sql immutable strict as $$
  select cardinality(extensions.vector_values(v));
$$;
create function extensions.vector_norm(v extensions.vector) returns double precision
language sql immutable strict as $$
  select sqrt(sum(x*x)) from unnest(extensions.vector_values(v)) x;
$$;
create function extensions.cosine_distance(a extensions.vector, b extensions.vector) returns double precision
language plpgsql immutable strict as $$
begin
  if extensions.vector_dims(a) <> extensions.vector_dims(b) then
    raise exception 'Different vector dimensions';
  end if;
  return 1 - (select sum(x*y) from unnest(extensions.vector_values(a), extensions.vector_values(b)) as v(x,y))
    / (extensions.vector_norm(a)*extensions.vector_norm(b));
end;
$$;
create operator extensions.<=> (
  function = extensions.cosine_distance,
  leftarg = extensions.vector,
  rightarg = extensions.vector
);
