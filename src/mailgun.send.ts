/** A successful response means Mailgun accepted the request for processing. */
export interface MailgunSendResult {
  status: number;
  id?: string;
}

export class MailgunSendError extends Error {
  override readonly name = 'MailgunSendError';

  constructor(readonly status?: number) {
    super('Mailgun send failed.');
  }
}

// Keep only the HTTP status. The SDK error can include headers and request details.
function requestError(error: unknown): MailgunSendError {
  const failure = error as {
    status?: number;
    type?: string;
    headers?: object;
  } | null;
  try {
    const status = failure?.status;
    // mailgun.js also uses 400 for timeouts and input errors without a response.
    if (
      status === 400 &&
      failure?.type === 'MailgunAPIError' &&
      !failure.headers
    ) {
      return new MailgunSendError();
    }
    if (
      typeof status === 'number' &&
      Number.isInteger(status) &&
      status >= 400 &&
      status < 600
    ) {
      return new MailgunSendError(status);
    }
  } catch {
    // Accessors on a thrown object can themselves throw with request details.
  }

  return new MailgunSendError();
}

/** Infer the message type from the client without importing browser types here. */
export async function sendMailgun<Message extends object>(
  client: {
    messages: {
      create: (domain: string, data: Message) => Promise<MailgunSendResult>;
    };
  },
  domain: string,
  data: NoInfer<Message>,
): Promise<MailgunSendResult> {
  let response: MailgunSendResult;
  try {
    response = await client.messages.create(domain, data);
    const status = response?.status;
    if (Number.isInteger(status) && status >= 200 && status < 300) {
      const { id } = response;
      return typeof id === 'string' ? { status, id } : { status };
    }
  } catch (error) {
    throw requestError(error);
  }

  throw requestError(response);
}
