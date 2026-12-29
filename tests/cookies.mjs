export const cookieJar = new Map();
export const cookies = async () => ({
  get: (name) => cookieJar.get(name),
  set: (name, value, options) => cookieJar.set(name, { name, value, ...options }),
  delete: (name) => cookieJar.delete(name),
});
