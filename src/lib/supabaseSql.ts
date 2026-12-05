import schemaSql from '../../supabase/schema.sql?raw';

// Import the schema source directly so the settings-page SQL cannot drift from deployment.
export const SUPABASE_SCHEMA_SQL: string = schemaSql;
