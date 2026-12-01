// Unit-test environment: jsdom has no IndexedDB, so install fake-indexeddb's globals (IDBRequest,
// IDBKeyRange, …). Tests that need a clean database assign `globalThis.indexedDB = new IDBFactory()`.
import 'fake-indexeddb/auto';
