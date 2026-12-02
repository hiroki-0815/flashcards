// Native modules that can't run in Node get a real Node equivalent (not a dummy).
jest.mock('expo-crypto', () => ({
  randomUUID: () => jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID(),
}));
