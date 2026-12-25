import type { MailgunClientOptions } from 'mailgun.js/definitions';
import { expectTypeOf } from 'vitest';
import {
  MailgunModule,
  type MailgunModuleOptions,
  type MailgunOptions,
  type MailgunOptionsFactory,
} from '../../src/index.js';

// Keep the Node-only configuration in sync with the SDK's public options.
type SdkOptions = Omit<MailgunModuleOptions, 'isGlobal' | 'username'> & {
  username: string;
};
expectTypeOf<SdkOptions>().toExtend<MailgunClientOptions>();
expectTypeOf<MailgunClientOptions>().toExtend<SdkOptions>();
expectTypeOf<keyof SdkOptions>().toEqualTypeOf<keyof MailgunClientOptions>();

class Config implements MailgunOptionsFactory {
  createMailgunOptions(): MailgunOptions {
    return { key: 'test-key' };
  }
}

MailgunModule.forRoot({ key: 'test-key', username: 'api', isGlobal: false });
MailgunModule.forRootAsync({ useClass: Config }, 'eu');
MailgunModule.forRootAsync({ useExisting: Config, isGlobal: false });

// @ts-expect-error Client names are strings.
MailgunModule.forRoot({ key: 'test-key' }, 42);
// @ts-expect-error The API key is required.
MailgunModule.forRoot({});
// @ts-expect-error The API key must be a string.
MailgunModule.forRoot({ key: 123 });
// @ts-expect-error The factory must return client options.
MailgunModule.forRootAsync({ useFactory: () => 'test-key' });
// @ts-expect-error The async factory must also supply a key.
MailgunModule.forRootAsync({ useFactory: () => ({ username: 'api' }) });
