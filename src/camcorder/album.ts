// the tapes and stills you've shot, kept in this browser (indexeddb), never
// sent anywhere. two stores: what each one is (with its little thumbnail),
// and the media itself, so listing the album doesn't pull every video in.

export type Kind = "photo" | "video";
export type Clip = {
  id: string;
  kind: Kind;
  name: string;
  created: number;
  // where it was shot: "café", "your room", "<name>'s room"
  place: string;
  mime: string;
  size: number;
  // seconds (videos only)
  duration: number;
  thumb: Blob;
};

const DB = "sukepuyagi-album";
const META = "clips";
const MEDIA = "media";
let opening: Promise<IDBDatabase> | null = null;
const changed = new Set<() => void>();

function db() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(META)) d.createObjectStore(META, { keyPath: "id" });
      if (!d.objectStoreNames.contains(MEDIA)) d.createObjectStore(MEDIA);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
const got = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
const tell = () => changed.forEach((fn) => fn());

// names: printable, one line, up to 60 characters
export const cleanClipName = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);

export async function addClip(c: Omit<Clip, "id" | "size">, media: Blob) {
  const d = await db();
  const id = `${c.created.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const tx = d.transaction([META, MEDIA], "readwrite");
  tx.objectStore(META).put({ ...c, id, size: media.size, name: cleanClipName(c.name) || c.kind });
  tx.objectStore(MEDIA).put(media, id);
  await done(tx);
  tell();
  return id;
}

// newest first
export async function listClips(): Promise<Clip[]> {
  const d = await db();
  const all = await got(d.transaction(META).objectStore(META).getAll() as IDBRequest<Clip[]>);
  return all.sort((a, b) => b.created - a.created);
}

export async function clipMedia(id: string): Promise<Blob | null> {
  const d = await db();
  return (await got(d.transaction(MEDIA).objectStore(MEDIA).get(id))) ?? null;
}

export async function renameClip(id: string, name: string) {
  const n = cleanClipName(name);
  if (!n) return;
  const d = await db();
  const tx = d.transaction(META, "readwrite");
  const store = tx.objectStore(META);
  const c = await got(store.get(id) as IDBRequest<Clip | undefined>);
  if (c) store.put({ ...c, name: n });
  await done(tx);
  tell();
}

export async function deleteClip(id: string) {
  const d = await db();
  const tx = d.transaction([META, MEDIA], "readwrite");
  tx.objectStore(META).delete(id);
  tx.objectStore(MEDIA).delete(id);
  await done(tx);
  tell();
}

export function onAlbum(fn: () => void) {
  changed.add(fn);
  return () => void changed.delete(fn);
}

export const extOf = (mime: string) => (mime.includes("mp4") ? "mp4" : mime.includes("webm") ? "webm" : mime.includes("png") ? "png" : "jpg");
