import { EntityManager } from 'typeorm';

export interface SqlResult<T> {
  rows: T[];
  affected: number;
}

/**
 * Raw SQL with a predictable result shape ({ rows, affected }) for the few set-based statements
 * (conditional updates, batch expiry) that are clearer in SQL than through the ORM.
 */
export async function runSql<T = Record<string, unknown>>(
  manager: EntityManager,
  sql: string,
  params: unknown[] = [],
): Promise<SqlResult<T>> {
  const queryRunner = manager.queryRunner ?? manager.connection.createQueryRunner();
  const ownsRunner = !manager.queryRunner;
  try {
    const result = await queryRunner.query(sql, params, true);
    const rows = (result.records ?? []) as T[];
    return { rows, affected: result.affected ?? rows.length };
  } finally {
    if (ownsRunner) await queryRunner.release();
  }
}

export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  const driverError = (error as { driverError?: { code?: string; constraint?: string } })?.driverError;
  if (driverError?.code !== '23505') return false;
  return constraint === undefined || driverError.constraint === constraint;
}
