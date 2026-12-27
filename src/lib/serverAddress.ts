/**
 * The address of a server someone typed, without what may follow it, such as
 * https://photos.example.com. The server accepts and refuses the same ones.
 */
export const serverAddress = (value: string): string | undefined => {
  try {
    const url = new URL(value.trim());
    const plain =
      ['', '/', '/api', '/api/'].includes(url.pathname) && !url.search && !url.hash && !url.username && !url.password;
    return plain && url.host && ['http:', 'https:'].includes(url.protocol) ? url.origin : undefined;
  } catch {
    return undefined;
  }
};
