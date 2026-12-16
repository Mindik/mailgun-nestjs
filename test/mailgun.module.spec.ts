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
  InjectMailgun,
  MAILGUN_TOKEN,
  MailgunModule,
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
    const registration = MailgunModule.forRoot({ ...options, isGlobal: false });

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
