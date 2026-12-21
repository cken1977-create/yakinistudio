// In-memory stand-in for @vercel/blob so handler tests never touch the real private order store.
export const mem = new Map();
export async function put(path, body) { mem.set(path, String(body)); return { pathname: path }; }
export async function get(path) { if (!mem.has(path)) return null; return { stream: new Response(mem.get(path)).body }; }
export async function list({ prefix = "" } = {}) { return { blobs: [...mem.keys()].filter((k) => k.startsWith(prefix)).map((pathname) => ({ pathname })), hasMore: false }; }
export async function del(path) { mem.delete(path); }
