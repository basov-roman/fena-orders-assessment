import { ValueTransformer } from 'typeorm';

/** Postgres returns NUMERIC as string to avoid precision loss; percentages fit safely in a JS number. */
export const numericTransformer: ValueTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | null) => (value === null || value === undefined ? null : Number(value)),
};
