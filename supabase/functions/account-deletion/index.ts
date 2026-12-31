import { createAccountDeletionService, type DeletionSecrets } from './service.ts';

const keys: (keyof DeletionSecrets)[] = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SITE_ORIGIN', 'REVENUECAT_SECRET_KEY'];
const env = Object.fromEntries(keys.map(key => [key, Deno.env.get(key) || ''])) as DeletionSecrets;
Deno.serve(createAccountDeletionService(env));
