import 'reflect-metadata';
import { Readable } from 'node:stream';
import {
  Inject,
  Injectable,
  Module,
  type ModuleMetadata,
} from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, type TestingModuleOptions } from '@nestjs/testing';
import NodeFormData from 'form-data';
import Mailgun from 'mailgun.js';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { MailgunClient } from '../src/client.js';
import {
  getMailgunToken,
  InjectMailgun,
  MAILGUN_TOKEN,
  MailgunModule,
  MailgunSendError,
  sendMailgun,
  type MailgunOptions,
  type MailgunOptionsFactory,
} from '../src/index.js';

@Injectable()
class Consumer {
  constructor(@InjectMailgun() readonly client: MailgunClient) {}
}

@Module({ providers: [Consumer] })
class FeatureModule {}

async function compile(
  metadata: ModuleMetadata,
  options?: TestingModuleOptions,
) {
  const app = await Test.createTestingModule(metadata, options).compile();
  onTestFinished(() => app.close());
  return app;
}

afterEach(() => vi.restoreAllMocks());

describe('Mailgun client', () => {
  it('shares one client between a sibling module and a token consumer', async () => {
    @Injectable()
    class TokenConsumer {
      constructor(@Inject(MAILGUN_TOKEN) readonly client: object) {}
    }

    const create = vi.spyOn(Mailgun.prototype, 'client');
    const registration = MailgunModule.forRoot({ key: 'sync-key' });
    expect(JSON.stringify(registration)).not.toContain('sync-key');

    const app = await compile({
      imports: [registration, FeatureModule],
      providers: [TokenConsumer],
    });

    const { client } = app.get(Consumer);
    expect(client).toBe(app.get(TokenConsumer).client);
    expect(client.messages.create).toBeTypeOf('function');
    expect(create).toHaveBeenCalledExactlyOnceWith({
      username: 'api',
      key: 'sync-key',
    });
  });

  it('passes SDK options through without exposing module scope to Mailgun', async () => {
    const create = vi.spyOn(Mailgun.prototype, 'client');
    const options = {
      key: 'my-key',
      username: 'custom-user',
      url: 'https://api.eu.mailgun.net',
      public_key: 'public-key',
      timeout: 5000,
      proxy: { host: 'proxy.example.test', port: 3128 },
    };
    const registration = MailgunModule.forRoot(
      { ...options, isGlobal: false },
      'eu',
    );

    await compile({ imports: [registration] });

    expect(create).toHaveBeenCalledExactlyOnceWith(options);
  });

  it('injects imported configuration into an async factory', async () => {
    const create = vi.spyOn(Mailgun.prototype, 'client');
    const registration = MailgunModule.forRootAsync({
      imports: [
        ConfigModule.forRoot({
          ignoreEnvFile: true,
          skipProcessEnv: true,
          load: [() => ({ mailgunKey: 'config-key' })],
        }),
      ],
      inject: [ConfigService],
      useFactory: async (config: ConfigService) => ({
        key: config.getOrThrow<string>('mailgunKey'),
        useFetch: true,
      }),
    });

    const app = await compile({ imports: [registration, FeatureModule] });

    expect(app.get(Consumer).client).toBe(app.get(MAILGUN_TOKEN));
    expect(create).toHaveBeenCalledExactlyOnceWith({
      username: 'api',
      key: 'config-key',
      useFetch: true,
    });
  });

  it('constructs useClass with dependencies from its imports', async () => {
    @Module({
      providers: [{ provide: 'KEY', useValue: 'class-key' }],
      exports: ['KEY'],
    })
    class KeysModule {}

    @Injectable()
    class Options implements MailgunOptionsFactory {
      constructor(@Inject('KEY') private readonly key: string) {}

      createMailgunOptions(): MailgunOptions {
        return { key: this.key };
      }
    }

    const create = vi.spyOn(Mailgun.prototype, 'client');
    const registration = MailgunModule.forRootAsync({
      imports: [KeysModule],
      useClass: Options,
    });

    await compile({ imports: [registration] });

    expect(create).toHaveBeenCalledWith({ username: 'api', key: 'class-key' });
  });

  it('reuses the imported useExisting provider', async () => {
    class Options implements MailgunOptionsFactory {
      createMailgunOptions = vi.fn(async () => ({ key: 'existing-key' }));
    }
    const options = new Options();

    @Module({
      providers: [{ provide: Options, useValue: options }],
      exports: [Options],
    })
    class OptionsModule {}

    const registration = MailgunModule.forRootAsync({
      imports: [OptionsModule],
      useExisting: Options,
    });
    const app = await compile({ imports: [registration, FeatureModule] });

    expect(options.createMailgunOptions).toHaveBeenCalledOnce();
    expect(app.get(Consumer).client.messages.create).toBeTypeOf('function');
  });
});

describe('message delivery', () => {
  async function prepareClient(options: MailgunOptions) {
    const app = await compile({ imports: [MailgunModule.forRoot(options)] });
    const client = app.get<MailgunClient>(MAILGUN_TOKEN);
    // Let the SDK construct the multipart body, then stop at its HTTP boundary.
    const send = vi
      .spyOn(client.request.requestProvider, 'makeRequest')
      .mockResolvedValue({ status: 200, body: { id: 'queued' } });

    return { client, send };
  }

  it('keeps stream attachments and template variables working by default', async () => {
    class Settings {
      get key() {
        return 'test-key';
      }

      get url() {
        return 'https://eu.example.test';
      }
    }

    const { client, send } = await prepareClient(new Settings());

    const result = await client.messages.create('example.test', {
      to: 'recipient@example.test',
      template: 'welcome',
      't:variables': { name: 'Alice' },
      attachment: { data: Readable.from('Hello'), filename: 'welcome.txt' },
    });

    expect(result).toEqual({ status: 200, id: 'queued' });
    expect(send).toHaveBeenCalledWith(
      'https://eu.example.test/v3/example.test/messages',
      'POST',
      { data: expect.any(NodeFormData) },
      expect.objectContaining({ isMultipartFormData: true }),
    );
  });

  it('uses native FormData for fetch', async () => {
    const { client, send } = await prepareClient({
      key: 'test-key',
      useFetch: true,
    });

    await client.messages.create('example.test', { text: 'Hello' });

    expect(send.mock.calls[0][2]).toEqual({ data: expect.any(FormData) });
  });

  it('returns only the ID and HTTP status for a template with an attachment', async () => {
    const { client, send } = await prepareClient({ key: 'test-key' });
    send.mockResolvedValue({
      status: 200,
      body: { id: 'queued', message: 'raw details' },
    });

    const result = await sendMailgun(client, 'example.test', {
      to: 'recipient@example.test',
      template: 'invoice',
      't:variables': JSON.stringify({ number: '123' }),
      attachment: {
        data: Buffer.from('%PDF-1.7'),
        filename: 'invoice.pdf',
        contentType: 'application/pdf',
      },
    });
    expect(result).toEqual({ id: 'queued', status: 200 });
    expect(send).toHaveBeenCalledOnce();
    const { data: form } = send.mock.calls[0][2] as { data: NodeFormData };
    expect(form).toBeInstanceOf(NodeFormData);
    const body = form.getBuffer().toString();
    expect(body).toContain('filename="invoice.pdf"');
    expect(body).toContain('application/pdf');
    expect(body).toContain('%PDF-1.7');
    expect(body).toContain('{"number":"123"}');
  });

  it('discards the SDK error and preserves only an HTTP failure status', async () => {
    const { client, send } = await prepareClient({ key: 'test-key' });
    send.mockRejectedValue(
      Object.assign(new Error('test-key'), {
        status: 429,
        headers: { authorization: 'test-key' },
        details: 'test-key',
      }),
    );

    const failure = await sendMailgun(client, 'example.test', {
      text: 'Hi',
    }).catch((error: Error) => error);
    expect(failure).toBeInstanceOf(MailgunSendError);
    expect(failure).toMatchObject({ status: 429 });
    expect(failure).not.toHaveProperty('cause');
    expect(String(failure) + JSON.stringify(failure)).not.toContain('test-key');
    expect(send).toHaveBeenCalledOnce();
  });

  it('rejects a resolved non-success status without retrying', async () => {
    const { client, send } = await prepareClient({ key: 'test-key' });
    send.mockResolvedValue({ status: 503, body: { message: 'test-key' } });
    await expect(
      sendMailgun(client, 'example.test', { text: 'Hi' }),
    ).rejects.toMatchObject({ name: 'MailgunSendError', status: 503 });
    expect(send).toHaveBeenCalledOnce();
  });

  it('distinguishes an HTTP 400 from the SDK fallback for network errors', async () => {
    const { client, send } = await prepareClient({ key: 'test-key' });
    const failure = { type: 'MailgunAPIError', status: 400 };
    send.mockRejectedValueOnce({ ...failure, message: 'ETIMEDOUT' });
    send.mockRejectedValueOnce({ ...failure, headers: {} });

    await expect(
      sendMailgun(client, 'example.test', { text: 'Hi' }),
    ).rejects.toMatchObject({
      name: 'MailgunSendError',
      status: undefined,
    });
    await expect(
      sendMailgun(client, 'example.test', { text: 'Hi' }),
    ).rejects.toMatchObject({
      name: 'MailgunSendError',
      status: 400,
    });
  });

  it('omits the synthetic 400 when the SDK rejects data before sending', async () => {
    const { client, send } = await prepareClient({ key: 'test-key' });

    // @ts-expect-error Exercise empty input from JavaScript applications.
    await expect(sendMailgun(client, 'example.test', {})).rejects.toMatchObject(
      {
        name: 'MailgunSendError',
        status: undefined,
      },
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('discards a failure whose status getter throws', async () => {
    const { client, send } = await prepareClient({ key: 'test-key' });
    send.mockRejectedValue({
      get status() {
        throw new Error('test-key');
      },
    });
    await expect(
      sendMailgun(client, 'example.test', { text: 'Hi' }),
    ).rejects.toThrow(new MailgunSendError());
  });

  it('sanitizes synchronous errors without an HTTP status', async () => {
    const client = {
      messages: {
        create: () => {
          throw new Error('test-key');
        },
      },
    };
    await expect(
      sendMailgun(client, 'example.test', { text: 'Hi' }),
    ).rejects.toThrow(new MailgunSendError());
  });
});

describe('local clients', () => {
  const registrations = {
    forRoot: (key: string) => MailgunModule.forRoot({ key, isGlobal: false }),
    forRootAsync: (key: string) =>
      MailgunModule.forRootAsync({
        isGlobal: false,
        useFactory: () => ({ key }),
      }),
  };

  for (const [name, register] of Object.entries(registrations)) {
    it(`${name} isolates clients when Nest hashes module metadata`, async () => {
      @Module({ imports: [register('key-a')], providers: [Consumer] })
      class FirstModule {}

      @Module({ imports: [register('key-b')], providers: [Consumer] })
      class SecondModule {}

      const create = vi.spyOn(Mailgun.prototype, 'client');
      const app = await compile(
        { imports: [FirstModule, SecondModule] },
        { moduleIdGeneratorAlgorithm: 'deep-hash' },
      );
      const first = app.select(FirstModule).get(Consumer, { strict: true });
      const second = app.select(SecondModule).get(Consumer, { strict: true });

      expect(first.client).not.toBe(second.client);
      expect(create.mock.calls.map(([options]) => options.key).sort()).toEqual([
        'key-a',
        'key-b',
      ]);
    });

    it(`${name} keeps the client out of sibling modules`, async () => {
      await expect(
        compile({ imports: [register('local-key'), FeatureModule] }),
      ).rejects.toThrow(/MAILGUN_TOKEN/);
    });
  }
});

describe('named clients', () => {
  it('injects the default client and two named accounts into one service', async () => {
    @Injectable()
    class Accounts {
      constructor(
        @InjectMailgun() readonly main: MailgunClient,
        @InjectMailgun('eu') readonly eu: MailgunClient,
        @InjectMailgun('us') readonly us: MailgunClient,
      ) {}
    }

    const create = vi.spyOn(Mailgun.prototype, 'client');
    const app = await compile({
      imports: [
        MailgunModule.forRoot({ key: 'main-key' }),
        MailgunModule.forRoot({ key: 'eu-key', isGlobal: false }, 'eu'),
        MailgunModule.forRootAsync(
          {
            useFactory: async () => ({ key: 'us-key' }),
          },
          'us',
        ),
      ],
      providers: [Accounts],
    });

    const { main, eu, us } = app.get(Accounts);
    expect(getMailgunToken()).toBe(MAILGUN_TOKEN);
    expect(main).toBe(app.get(MAILGUN_TOKEN));
    expect(eu).toBe(app.get(getMailgunToken('eu')));
    expect(us).toBe(app.get(getMailgunToken('us')));

    const clients = new Map(
      create.mock.calls.map(([options], index) => [
        options.key,
        create.mock.results[index].value,
      ]),
    );
    expect(main).toBe(clients.get('main-key'));
    expect(eu).toBe(clients.get('eu-key'));
    expect(us).toBe(clients.get('us-key'));
  });

  it('does not expose a named account as the default client', async () => {
    await expect(
      compile({
        imports: [MailgunModule.forRoot({ key: 'eu-key' }, 'eu')],
        providers: [Consumer],
      }),
    ).rejects.toThrow(/MAILGUN_TOKEN/);
  });

  it.each(['', '  ', ' eu', 'eu ', null, 42])(
    'rejects invalid name %# without echoing its value',
    (name) => {
      expect(() => {
        // @ts-expect-error Exercise invalid inputs from JavaScript applications.
        MailgunModule.forRoot({ key: 'test-key' }, name);
      }).toThrow(
        new Error(
          'MailgunModule: name must be a non-empty string without surrounding whitespace.',
        ),
      );
    },
  );

  it('keeps an application config name separate from the injection token', async () => {
    const config = { name: 'old-config', key: 'test-key' };
    for (const registration of [
      MailgunModule.forRoot(config),
      MailgunModule.forRootAsync({ useFactory: () => config }),
    ]) {
      const app = await compile({
        imports: [registration],
        providers: [Consumer],
      });
      expect(app.get(Consumer).client).toBe(app.get(MAILGUN_TOKEN));
    }
  });
});

describe('configuration errors', () => {
  it.each([undefined, null, '', '  \t', 42, { secret: 'private' }])(
    'rejects invalid key %# without echoing its value',
    async (key) => {
      // @ts-expect-error Exercise invalid inputs from JavaScript applications.
      const registration = MailgunModule.forRoot({ key });
      await expect(compile({ imports: [registration] })).rejects.toThrow(
        new Error('MailgunModule: API key is required.'),
      );
    },
  );

  it('validates async results at application startup', async () => {
    const registration = MailgunModule.forRootAsync({
      useFactory: async () => ({ key: ' ' }),
    });
    await expect(compile({ imports: [registration] })).rejects.toThrow(
      new Error('MailgunModule: API key is required.'),
    );
  });

  it('rejects an explicitly blank username', async () => {
    const registration = MailgunModule.forRoot({ key: 'key', username: ' ' });
    await expect(compile({ imports: [registration] })).rejects.toThrow(
      /username/i,
    );
  });

  it('rejects scope returned by a factory', async () => {
    const registration = MailgunModule.forRootAsync({
      // @ts-expect-error Scope belongs to the registration.
      useFactory: () => ({ key: 'private-key', isGlobal: false }),
    });
    await expect(compile({ imports: [registration] })).rejects.toThrow(
      /isGlobal/,
    );
  });

  it('requires exactly one async strategy and limits inject to useFactory', () => {
    const useFactory = () => ({ key: 'key' });
    class Options {
      createMailgunOptions = useFactory;
    }

    // @ts-expect-error No strategy
    expect(() => MailgunModule.forRootAsync({})).toThrow(/exactly one/);
    expect(() => {
      // @ts-expect-error Conflicting strategies
      MailgunModule.forRootAsync({ useFactory, useClass: Options });
    }).toThrow(/exactly one/);
    expect(() => {
      // @ts-expect-error Only useFactory accepts inject.
      MailgunModule.forRootAsync({ useClass: Options, inject: [] });
    }).toThrow(/inject/);
  });
});
