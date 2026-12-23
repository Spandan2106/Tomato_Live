WHERE table_schema = 'public'
AND table_name IN ('users', 'riders')
ORDER BY table_name, ordinal_position;
