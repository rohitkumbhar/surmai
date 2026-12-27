import { describe, expect, it } from 'vitest';

import { serverAddress } from '@src/lib/serverAddress.ts';

describe('serverAddress', () => {
  it.each([
    ['https://photos.example.com', 'https://photos.example.com'],
    [' https://Photos.Example.com:443/ ', 'https://photos.example.com'],
    ['http://immich-server:2283/api', 'http://immich-server:2283'],
  ])('takes %s', (typed, address) => expect(serverAddress(typed)).toBe(address));

  it.each([
    '',
    'photos.example.com',
    'ftp://photos.example.com',
    'https://photos.example.com/share/abc',
    'https://photos.example.com/?a=1',
    'https://user:secret@photos.example.com',
  ])('refuses %s', (typed) => expect(serverAddress(typed)).toBeUndefined());
});
