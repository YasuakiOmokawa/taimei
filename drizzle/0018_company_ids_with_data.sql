CREATE FUNCTION "company_ids_with_data"() RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT company_id
  FROM (
    SELECT company_id, 1 AS turn FROM teams
    UNION ALL
    SELECT company_id, 2 FROM company_team_list_versions
  ) AS listed
  GROUP BY company_id
  ORDER BY min(turn), company_id
$$;
