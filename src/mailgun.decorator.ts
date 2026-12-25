import { Inject } from '@nestjs/common';
import { getMailgunToken } from './mailgun.constants.js';

export const InjectMailgun = (name?: string) => Inject(getMailgunToken(name));
