import {
  ConfigurableModuleBuilder,
  type DynamicModule,
  Module,
} from '@nestjs/common';
import NodeFormData from 'form-data';
import Mailgun from 'mailgun.js';
import { getMailgunToken } from './mailgun.constants.js';
import type {
  MailgunModuleAsyncOptions,
  MailgunModuleOptions,
  MailgunOptions,
} from './mailgun.options.js';

// Keep local registrations distinct even when Nest hashes identical factories.
const { ConfigurableModuleClass, MODULE_OPTIONS_TOKEN } =
  new ConfigurableModuleBuilder<MailgunOptions>({ alwaysTransient: true })
    .setFactoryMethodName('createMailgunOptions')
    .build();

// Read class getters too. Object spread can silently drop a custom API URL.
function clientOptions(options: MailgunModuleOptions) {
  const {
    key,
    username = 'api',
    url,
    timeout,
    proxy,
    public_key,
    useFetch,
  } = options ?? {};
  return { key, username, url, timeout, proxy, public_key, useFetch };
}

function createClient(options: MailgunOptions) {
  const settings = clientOptions(options);
  const { key, username } = settings;
  if (typeof key !== 'string' || !key.trim()) {
    throw new Error('MailgunModule: API key is required.');
  }
  if (typeof username !== 'string' || !username.trim()) {
    throw new Error('MailgunModule: username must be a non-empty string.');
  }
  if (options.isGlobal !== undefined) {
    throw new Error(
      'MailgunModule: set isGlobal on forRootAsync, outside the factory.',
    );
  }

  // Node streams need form-data. The SDK's fetch transport requires native FormData.
  const sdk = new Mailgun(settings.useFetch ? FormData : NodeFormData);
  return sdk.client(settings);
}

@Module({})
export class MailgunModule {
  static forRoot(options: MailgunModuleOptions, name?: string): DynamicModule {
    // Capture credentials in the factory, outside serializable module metadata.
    const settings = clientOptions(options);
    return this.forRootAsync(
      {
        isGlobal: options?.isGlobal,
        useFactory: () => settings,
      },
      name,
    );
  }

  static forRootAsync(
    options: MailgunModuleAsyncOptions,
    name?: string,
  ): DynamicModule {
    const strategies = [
      options?.useFactory,
      options?.useClass,
      options?.useExisting,
    ].filter((strategy) => strategy !== undefined);

    if (strategies.length !== 1 || typeof strategies[0] !== 'function') {
      throw new Error(
        'MailgunModule: provide exactly one of useFactory, useClass or useExisting.',
      );
    }
    if (options.inject !== undefined && !options.useFactory) {
      throw new Error('MailgunModule: only useFactory accepts inject.');
    }

    const token = getMailgunToken(name);
    const registration = ConfigurableModuleClass.registerAsync(options);

    return {
      ...registration,
      module: this,
      global: options.isGlobal ?? true,
      providers: [
        ...(registration.providers ?? []),
        {
          provide: token,
          useFactory: createClient,
          inject: [MODULE_OPTIONS_TOKEN],
        },
      ],
      exports: [token],
    };
  }
}
