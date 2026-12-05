import { describe, expect, it } from 'vitest';
import { loadConfig, NUMBERS, SECRETS, SETTINGS } from './config.ts';
import { fast, HOSTILE, sameOn } from '../test/redos.ts';

const noFile: (path: string) => string = () => {
  throw new Error('no file');
};
// The tests of other settings run without the mail code, which needs SMTP.
// The key that seals the secrets (#620): required, so every environment has one.
const KEY = Buffer.alloc(32, 7).toString('base64');
const key = { NOVA_DATA_KEY: KEY };
const base = {
  NOVA_PUBLIC_URL: 'https://game.example.org',
  NOVA_EMAIL_LOGIN_CODES: '0',
  ...key,
};
const url = { NOVA_PUBLIC_URL: 'https://game.example.org', ...key };
const off = { NOVA_EMAIL_LOGIN_CODES: '0', ...key };
const mail = {
  SMTP_HOST: 'mail.example.org',
  SMTP_PORT: '465',
  MAIL_FROM: 'game@example.org',
};

const ok = (
  env: Record<string, string>,
  read: (p: string) => string = noFile,
) => {
  const r = loadConfig(env, read);
  if ('errors' in r) throw new Error(r.errors.join('\n'));
  return r.config;
};
const errors = (
  env: Record<string, string>,
  read: (p: string) => string = noFile,
): string[] => {
  const r = loadConfig(env, read);
  return 'errors' in r ? r.errors : [];
};

describe('configuration', () => {
  it('takes the instance, production unless set (#654)', () => {
    for (const instance of ['production', 'demo', 'test'])
      expect(ok({ ...url, ...mail, NOVA_INSTANCE: instance }).instance).toBe(
        instance,
      );
    expect(errors({ ...url, ...mail, NOVA_INSTANCE: 'staging' })).toContain(
      'NOVA_INSTANCE: production, demo, test, got "staging".',
    );
  });

  it('has safe defaults', () => {
    expect(ok({ ...url, ...mail })).toEqual({
      instance: 'production',
      host: '127.0.0.1',
      port: 8080,
      dataDir: './data',
      publicUrl: 'https://game.example.org',
      secureCookies: true,
      trustProxy: false,
      sessionDays: 30,
      passwordMinLength: 15,
      inviteDays: 7,
      rateLimitAttempts: 20,
      rateLimitMinutes: 10,
      emailLoginCodes: true,
      webPush: false,
      smtp: {
        host: 'mail.example.org',
        port: 465,
        tls: 'true',
        username: '',
        password: '',
        from: 'game@example.org',
      },
      dataKey: Buffer.alloc(32, 7),
    });
  });

  describe('the key of the data (#620)', () => {
    const KEY_ERROR = (error: string): string[] => [
      expect.stringContaining(error) as string,
    ];

    it('is required: without it the server does not start, and the error says how to make it', () => {
      const [error] = errors({ ...base, NOVA_DATA_KEY: '' });
      expect(error).toContain('NOVA_DATA_KEY_FILE is required.');
      expect(error).toContain('openssl rand -base64 32 > secrets/data_key');
      expect(error).toContain('Back it up apart from the data');
    });

    it('is 32 bytes as base64, anything else is refused', () => {
      for (const NOVA_DATA_KEY of [
        'short',
        Buffer.alloc(31).toString('base64'),
        Buffer.alloc(33).toString('base64'),
      ])
        expect(errors({ ...base, NOVA_DATA_KEY }), NOVA_DATA_KEY).toEqual(
          KEY_ERROR('NOVA_DATA_KEY must be 32 random bytes as base64'),
        );
    });

    it('comes from a file, as the other secrets do, and a file that cannot be read is named once', () => {
      const env = {
        ...url,
        NOVA_EMAIL_LOGIN_CODES: '0',
        NOVA_DATA_KEY: undefined,
        NOVA_DATA_KEY_FILE: '/run/secrets/data_key',
      } as unknown as Record<string, string>;
      expect(ok(env, () => `${KEY}\n`).dataKey).toEqual(Buffer.alloc(32, 7));
      expect(errors(env)).toEqual(
        KEY_ERROR('NOVA_DATA_KEY_FILE: cannot read /run/secrets/data_key'),
      );
      expect(errors(env)).toHaveLength(1);
    });
  });

  it('asks for the mail code unless it is set to 0 (94b, #401)', () => {
    expect(errors(url)).toEqual([
      'NOVA_EMAIL_LOGIN_CODES is on by default and requires SMTP_HOST and the mail settings; set NOVA_EMAIL_LOGIN_CODES=0 to sign in without a mail code.',
    ]);
    expect(
      ok({ ...url, ...mail, NOVA_EMAIL_LOGIN_CODES: '' }).emailLoginCodes,
    ).toBe(true);
    expect(ok({ ...url, NOVA_EMAIL_LOGIN_CODES: '0' })).toMatchObject({
      emailLoginCodes: false,
      smtp: null,
    });
    expect(errors({ ...url, ...mail, NOVA_EMAIL_LOGIN_CODES: 'on' })).toEqual([
      'NOVA_EMAIL_LOGIN_CODES: 0 or 1, got "on".',
    ]);
  });

  it('requires SMTP for email login codes', () => {
    expect(errors({ ...base, NOVA_EMAIL_LOGIN_CODES: '1' })).toContain(
      'NOVA_EMAIL_LOGIN_CODES is on by default and requires SMTP_HOST and the mail settings; set NOVA_EMAIL_LOGIN_CODES=0 to sign in without a mail code.',
    );
    expect(
      ok({
        ...base,
        NOVA_EMAIL_LOGIN_CODES: '1',
        SMTP_HOST: 'mail.example.org',
        SMTP_PORT: '465',
        MAIL_FROM: 'game@example.org',
      }).emailLoginCodes,
    ).toBe(true);
  });

  it('requires HTTPS when Web Push is enabled', () => {
    expect(ok({ ...base, NOVA_WEB_PUSH: '1' }).webPush).toBe(true);
    expect(
      errors({ NOVA_PUBLIC_URL: 'http://localhost:8080', NOVA_WEB_PUSH: '1' }),
    ).toContain('NOVA_WEB_PUSH requires an HTTPS NOVA_PUBLIC_URL.');
  });

  it('reads the values and trims them', () => {
    const c = ok({
      ...off,
      NOVA_PUBLIC_URL: ' http://localhost:8080/ ',
      NOVA_HOST: '0.0.0.0',
      NOVA_PORT: '9000',
      NOVA_DATA_DIR: '/data',
      NOVA_TRUST_PROXY: '1',
      NOVA_SESSION_DAYS: '365',
      NOVA_INVITE_DAYS: '1',
      NOVA_RATE_LIMIT_ATTEMPTS: '5',
      NOVA_RATE_LIMIT_MINUTES: '1440',
    });
    expect(c).toMatchObject({
      publicUrl: 'http://localhost:8080',
      secureCookies: false,
      host: '0.0.0.0',
      port: 9000,
      dataDir: '/data',
      trustProxy: true,
      sessionDays: 365,
      inviteDays: 1,
      rateLimitAttempts: 5,
      rateLimitMinutes: 1440,
    });
    expect(ok({ ...base, NOVA_TRUST_PROXY: '0', NOVA_PORT: '' }).port).toBe(
      8080,
    );
  });

  it('requires a public address without a path', () => {
    expect(errors(off)).toEqual([
      'NOVA_PUBLIC_URL is required: the address of the game as players open it.',
    ]);
    for (const bad of [
      'ftp://x.org',
      'not a url',
      'https://x.org/game',
      'https://x.org/?a=1',
    ])
      expect(errors({ ...off, NOVA_PUBLIC_URL: bad })).toEqual([
        `NOVA_PUBLIC_URL: an http(s) address without a path, got "${bad}".`,
      ]);
  });

  it('reports every invalid number and flag at once', () => {
    expect(
      errors({
        ...base,
        NOVA_PORT: '0',
        NOVA_SESSION_DAYS: '366',
        NOVA_INVITE_DAYS: '1.5',
        NOVA_TRUST_PROXY: 'yes',
      }),
    ).toEqual([
      'NOVA_PORT: a whole number from 1 to 65535, got "0".',
      'NOVA_TRUST_PROXY: 0 or 1, got "yes".',
      'NOVA_SESSION_DAYS: a whole number from 1 to 365, got "366".',
      'NOVA_INVITE_DAYS: a whole number from 1 to 30, got "1.5".',
    ]);
  });

  it('reads SMTP with the TLS mode', () => {
    const smtp = {
      SMTP_HOST: 'mail.example.org',
      SMTP_PORT: '587',
      MAIL_FROM: 'game@example.org',
    };
    expect(ok({ ...base, ...smtp }).smtp).toEqual({
      host: 'mail.example.org',
      port: 587,
      tls: 'true',
      username: '',
      password: '',
      from: 'game@example.org',
    });
    expect(ok({ ...base, ...smtp, SMTP_TLS: 'starttls' }).smtp?.tls).toBe(
      'starttls',
    );
    expect(ok({ ...base, ...smtp, SMTP_TLS: 'false' }).smtp?.tls).toBe('false');
    expect(errors({ ...base, ...smtp, SMTP_TLS: 'yes' })).toEqual([
      'SMTP_TLS: true, starttls or false, got "yes".',
    ]);
    expect(errors({ ...base, SMTP_HOST: 'h' })).toEqual([
      'SMTP_PORT is required when SMTP_HOST is set.',
      'MAIL_FROM is required when SMTP_HOST is set: the sender address of the invitations.',
    ]);
    expect(errors({ ...base, ...smtp, SMTP_USERNAME: 'me' })).toEqual([
      'SMTP_USERNAME is set but SMTP_PASSWORD is empty.',
    ]);
  });

  it('reads secrets from files and refuses both ways at once', () => {
    const files: Record<string, string> = {
      '/run/secrets/pw': 'p@ss word\n',
      '/run/secrets/user': 'me',
    };
    const read = (f: string): string => {
      if (!(f in files)) throw new Error('missing');
      return files[f]!;
    };
    const smtp = { SMTP_HOST: 'h', SMTP_PORT: '465', MAIL_FROM: 'a@b.c' };
    const c = ok(
      {
        ...base,
        ...smtp,
        SMTP_USERNAME_FILE: '/run/secrets/user',
        SMTP_PASSWORD_FILE: '/run/secrets/pw',
      },
      read,
    );
    expect(c.smtp).toMatchObject({ username: 'me', password: 'p@ss word' });
    expect(
      ok({ ...base, ...smtp, SMTP_USERNAME: 'u', SMTP_PASSWORD: ' direct ' })
        .smtp?.password,
    ).toBe(' direct ');
    expect(
      errors(
        {
          ...base,
          ...smtp,
          SMTP_PASSWORD: 'x',
          SMTP_PASSWORD_FILE: '/run/secrets/pw',
        },
        read,
      ),
    ).toEqual([
      'SMTP_PASSWORD and SMTP_PASSWORD_FILE are both set; use one of them.',
    ]);
    expect(
      errors({ ...base, ...smtp, SMTP_PASSWORD_FILE: '/nope' }, read),
    ).toEqual([
      'SMTP_PASSWORD_FILE: cannot read /nope. It must exist and be readable for the user of the server (uid 1000 in the image).',
    ]);
  });

  it('lists every variable for the documentation', () => {
    expect(SETTINGS).toContain('NOVA_PUBLIC_URL');
    for (const n of Object.values(NUMBERS)) expect(SETTINGS).toContain(n.name);
    for (const s of SECRETS) expect(SETTINGS).toContain(s);
  });
});

describe('the slashes at the end of the public address in linear time (#367)', () => {
  const PATH = 'https://game.example.org/p';

  it('are removed as the expression without the start of a run removed them', () => {
    const OLD = /\/+$/;
    sameOn(['/', 'a', '//'], (rest) => {
      expect(errors({ ...off, NOVA_PUBLIC_URL: `${PATH}${rest}` })).toEqual([
        `NOVA_PUBLIC_URL: an http(s) address without a path, got "${`${PATH}${rest}`.replace(OLD, '')}".`,
      ]);
    });
    expect(
      ok({ ...off, NOVA_PUBLIC_URL: 'https://game.example.org///' }).publicUrl,
    ).toBe('https://game.example.org');
  });

  it('reads many slashes before the end fast (before: about 2 s)', () => {
    const url = `https://game.example.org${'/'.repeat(HOSTILE)}a`;
    expect(fast(() => errors({ ...off, NOVA_PUBLIC_URL: url }))).toHaveLength(
      1,
    );
  });
});
