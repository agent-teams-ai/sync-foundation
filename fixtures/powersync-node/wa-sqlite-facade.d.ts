/**
 * Fixture-only declaration for the untyped internal import in PowerSync Web 2.7.0.
 * WA-SQLite 2.0.10 exposes the runtime class but omits this subpath declaration.
 * The constructor and the public VFS contract are verified against:
 * https://github.com/powersync-ja/wa-sqlite/blob/v2.0.10/src/FacadeVFS.js
 * Remove when upstream publishes the missing declaration.
 */
declare module "@journeyapps/wa-sqlite/src/FacadeVFS.js" {
  type FacadeInstance = SQLiteVFS & {
    readonly getFilename: (file: number) => string;
    readonly jOpen: (name: string | null, file: number, flags: number, outFlags: DataView) => number | Promise<number>;
    readonly jDelete: (name: string, syncDir: number) => number | Promise<number>;
    readonly jAccess: (name: string, flags: number, result: DataView) => number | Promise<number>;
    readonly jFullPathname: (name: string, out: Uint8Array) => number | Promise<number>;
    readonly jGetLastError: (out: Uint8Array) => number | Promise<number>;
    readonly jClose: (file: number) => number | Promise<number>;
    readonly jRead: (file: number, data: Uint8Array, offset: number) => number | Promise<number>;
    readonly jWrite: (file: number, data: Uint8Array, offset: number) => number | Promise<number>;
    readonly jTruncate: (file: number, size: number) => number | Promise<number>;
    readonly jSync: (file: number, flags: number) => number | Promise<number>;
    readonly jFileSize: (file: number, size: DataView) => number | Promise<number>;
    readonly jLock: (file: number, lock: number) => number | Promise<number>;
    readonly jUnlock: (file: number, lock: number) => number | Promise<number>;
    readonly jCheckReservedLock: (file: number, result: DataView) => number | Promise<number>;
    readonly jFileControl: (file: number, operation: number, argument: DataView) => number | Promise<number>;
    readonly jSectorSize: (file: number) => number | Promise<number>;
    readonly jDeviceCharacteristics: (file: number) => number | Promise<number>;
  };
  export const FacadeVFS: new (name: string, module: object) => FacadeInstance;
}
