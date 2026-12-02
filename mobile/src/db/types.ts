import type { ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';

import type * as schema from './schema';

/** The app's Drizzle database. Services and repositories receive it as a parameter. */
export type Db = ExpoSQLiteDatabase<typeof schema>;

/** A transaction handle; repositories accept either, so services can group writes. */
export type DbTx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | DbTx;
