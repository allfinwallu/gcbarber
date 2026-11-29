import { createClient } from '@supabase/supabase-js'

const supabaseUrl = 'https://vezwrqepspisxeinyffi.supabase.co'
const supabaseAnonKey = 'sb_publishable_A52DUTcMdtX5wYJkBk3j1A_mCroxKK8'

export const supabase = createClient(supabaseUrl, supabaseAnonKey)
