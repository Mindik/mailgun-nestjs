export { MailgunModule } from './mailgun.module.js';
export { InjectMailgun } from './mailgun.decorator.js';
export { getMailgunToken, MAILGUN_TOKEN } from './mailgun.constants.js';
export {
  MailgunSendError,
  sendMailgun,
  type MailgunSendResult,
} from './mailgun.send.js';

export type {
  MailgunOptions,
  MailgunModuleOptions,
  MailgunModuleAsyncOptions,
  MailgunOptionsFactory,
} from './mailgun.options.js';
