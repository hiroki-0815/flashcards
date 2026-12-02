import { randomUUID } from 'expo-crypto';

/** New row ID: a UUID generated on the device, so rows can later sync without ID clashes. */
export const newId = (): string => randomUUID();
