import type { Database } from './database'
import type { Database as GeneratedDatabase } from './database.types'

type TableName = keyof GeneratedDatabase['public']['Tables']

/** Row of a public table, with check-constrained text columns narrowed to domain unions. */
export type Tables<T extends TableName> = Database['public']['Tables'][T]['Row']
export type TablesInsert<T extends TableName> =
  GeneratedDatabase['public']['Tables'][T]['Insert']
export type TablesUpdate<T extends TableName> =
  GeneratedDatabase['public']['Tables'][T]['Update']
