/**
 * TRUFOCUS STUDIO ERP — PHASE 3A READ-ONLY LEGACY WRITE GUARD
 * 
 * Enforces zero-mutation guarantees for legacy Firestore and LocalStorage data sources.
 * Any attempt to invoke set, update, delete, batch write, or localStorage write
 * operations will throw LegacyWriteForbiddenError and increment security audit metrics.
 */

export class LegacyWriteForbiddenError extends Error {
  constructor(operation, target) {
    super(`[LEGACY_WRITE_GUARD_VIOLATION] Mutation operation '${operation}' on target '${target}' is strictly forbidden in Phase 3A read-only mode.`);
    this.name = 'LegacyWriteForbiddenError';
    this.code = 'LEGACY_WRITE_FORBIDDEN';
    this.operation = operation;
    this.target = target;
    this.timestamp = new Date().toISOString();
  }
}

class LegacyGuardMetrics {
  constructor() {
    this.readOperations = 0;
    this.writeOperationsBlocked = 0;
    this.totalOperations = 0;
    this.violations = [];
  }

  recordRead(operation, target) {
    this.readOperations++;
    this.totalOperations++;
  }

  recordBlockedWrite(operation, target) {
    this.writeOperationsBlocked++;
    this.totalOperations++;
    const violation = {
      operation,
      target,
      timestamp: new Date().toISOString(),
    };
    this.violations.push(violation);
  }

  getMetrics() {
    return {
      readOperations: this.readOperations,
      writeOperationsBlocked: this.writeOperationsBlocked,
      totalOperations: this.totalOperations,
      violations: [...this.violations],
      isClean: this.writeOperationsBlocked === 0,
    };
  }

  reset() {
    this.readOperations = 0;
    this.writeOperationsBlocked = 0;
    this.totalOperations = 0;
    this.violations = [];
  }
}

export const guardMetrics = new LegacyGuardMetrics();

/**
 * Wraps a Firestore database instance or reader in a read-only proxy.
 * Blocks all writes, updates, deletes, and batch mutations.
 */
export function createReadOnlyFirestoreProxy(rawFirestore = {}) {
  const handler = {
    get(target, prop, receiver) {
      const propStr = String(prop);

      // Mutating method names to block immediately
      const forbiddenMethods = [
        'setDoc', 'updateDoc', 'deleteDoc', 'addDoc',
        'writeBatch', 'batch', 'commit', 'delete'
      ];

      if (forbiddenMethods.includes(propStr)) {
        return function (...args) {
          guardMetrics.recordBlockedWrite(propStr, 'firestore');
          throw new LegacyWriteForbiddenError(propStr, 'firestore');
        };
      }

      // Intercept runTransaction to enforce read-only
      if (propStr === 'runTransaction') {
        return async function (updateFunction, ...args) {
          guardMetrics.recordRead('runTransaction', 'firestore');
          const readOnlyTx = {
            get: (docRef) => {
              guardMetrics.recordRead('transaction.get', 'firestore');
              return docRef.get ? docRef.get() : { exists: () => false, data: () => null };
            },
            set: () => {
              guardMetrics.recordBlockedWrite('transaction.set', 'firestore');
              throw new LegacyWriteForbiddenError('transaction.set', 'firestore');
            },
            update: () => {
              guardMetrics.recordBlockedWrite('transaction.update', 'firestore');
              throw new LegacyWriteForbiddenError('transaction.update', 'firestore');
            },
            delete: () => {
              guardMetrics.recordBlockedWrite('transaction.delete', 'firestore');
              throw new LegacyWriteForbiddenError('transaction.delete', 'firestore');
            }
          };
          return updateFunction(readOnlyTx);
        };
      }

      // Intercept doc/collection to ensure returned reference cannot mutate
      if (propStr === 'doc' || propStr === 'collection') {
        return function (...args) {
          guardMetrics.recordRead(propStr, args[0] || 'firestore_ref');
          const rawResult = typeof target[prop] === 'function' ? target[prop](...args) : {};
          return createReadOnlyDocRefProxy(rawResult, args[0] || 'firestore_ref');
        };
      }

      // Safe read methods
      if (['getDoc', 'getDocs', 'get', 'listDocuments', 'listCollections'].includes(propStr)) {
        return function (...args) {
          guardMetrics.recordRead(propStr, args[0]?.path || 'firestore');
          return typeof target[prop] === 'function' ? target[prop](...args) : Promise.resolve([]);
        };
      }

      const val = Reflect.get(target, prop, receiver);
      if (typeof val === 'function') {
        return function (...args) {
          guardMetrics.recordRead(propStr, 'firestore');
          return val.apply(target, args);
        };
      }
      return val;
    }
  };

  return new Proxy(rawFirestore, handler);
}

/**
 * Wraps a Firestore document or collection reference to prevent mutating calls
 */
function createReadOnlyDocRefProxy(ref = {}, targetName = 'ref') {
  return new Proxy(ref, {
    get(target, prop, receiver) {
      const propStr = String(prop);
      const forbidden = ['set', 'update', 'delete', 'add'];
      if (forbidden.includes(propStr)) {
        return function () {
          guardMetrics.recordBlockedWrite(`docRef.${propStr}`, targetName);
          throw new LegacyWriteForbiddenError(`docRef.${propStr}`, targetName);
        };
      }
      if (propStr === 'get') {
        return function (...args) {
          guardMetrics.recordRead('docRef.get', targetName);
          return typeof target.get === 'function' ? target.get(...args) : Promise.resolve({ exists: false, data: () => null });
        };
      }
      return Reflect.get(target, prop, receiver);
    }
  });
}

/**
 * Wraps a browser or memory LocalStorage instance in a read-only proxy.
 * Blocks setItem, removeItem, and clear.
 */
export function createReadOnlyLocalStorageProxy(rawStorage = {}) {
  // If simulated/mock storage is passed
  const store = rawStorage || {};

  return new Proxy(store, {
    get(target, prop, receiver) {
      const propStr = String(prop);

      if (['setItem', 'removeItem', 'clear'].includes(propStr)) {
        return function (key, val) {
          guardMetrics.recordBlockedWrite(`localStorage.${propStr}`, key || 'storage');
          throw new LegacyWriteForbiddenError(`localStorage.${propStr}`, key || 'storage');
        };
      }

      if (propStr === 'getItem') {
        return function (key) {
          guardMetrics.recordRead('localStorage.getItem', key);
          if (typeof target.getItem === 'function') {
            return target.getItem(key);
          }
          return target[key] !== undefined ? target[key] : null;
        };
      }

      if (propStr === 'key') {
        return function (index) {
          guardMetrics.recordRead('localStorage.key', String(index));
          if (typeof target.key === 'function') {
            return target.key(index);
          }
          const keys = Object.keys(target);
          return keys[index] || null;
        };
      }

      if (propStr === 'length') {
        if ('length' in target && typeof target.length === 'number') {
          return target.length;
        }
        return Object.keys(target).length;
      }

      // Direct property reads
      guardMetrics.recordRead('localStorage.prop', propStr);
      return Reflect.get(target, prop, receiver);
    },

    set(target, prop, value) {
      guardMetrics.recordBlockedWrite('localStorage.direct_set', String(prop));
      throw new LegacyWriteForbiddenError('localStorage.direct_set', String(prop));
    },

    deleteProperty(target, prop) {
      guardMetrics.recordBlockedWrite('localStorage.delete', String(prop));
      throw new LegacyWriteForbiddenError('localStorage.delete', String(prop));
    }
  });
}
