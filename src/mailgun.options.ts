import type {
  ConfigurableModuleAsyncOptions,
  ConfigurableModuleOptionsFactory,
} from '@nestjs/common';

interface ModuleExtras {
  /** Expose the client to all modules. Defaults to true. */
  isGlobal?: boolean;
}

// Keep SDK declarations that reference browser globals out of the Nest entry point.
export interface MailgunModuleOptions extends ModuleExtras {
  key: string;
  /** Defaults to "api". */
  username?: string;
  url?: string;
  public_key?: string;
  timeout?: number;
  proxy?: {
    host: string;
    port: number;
    auth?: { username: string; password: string };
    protocol?: string;
  };
  /** Use native fetch and FormData. Incompatible with proxy. */
  useFetch?: boolean;
}

/** Options returned by a factory. Set isGlobal on the registration itself. */
export type MailgunOptions = MailgunModuleOptions & { isGlobal?: never };

export type MailgunOptionsFactory = ConfigurableModuleOptionsFactory<
  MailgunOptions,
  'createMailgunOptions'
>;

type AsyncOptions = ConfigurableModuleAsyncOptions<
  MailgunOptions,
  'createMailgunOptions'
>;

export type MailgunModuleAsyncOptions = ModuleExtras &
  Pick<AsyncOptions, 'imports'> &
  (
    | {
        useFactory: NonNullable<AsyncOptions['useFactory']>;
        inject?: AsyncOptions['inject'];
        useClass?: never;
        useExisting?: never;
      }
    | {
        useClass: NonNullable<AsyncOptions['useClass']>;
        useExisting?: never;
        useFactory?: never;
        inject?: never;
      }
    | {
        useExisting: NonNullable<AsyncOptions['useExisting']>;
        useClass?: never;
        useFactory?: never;
        inject?: never;
      }
  );
