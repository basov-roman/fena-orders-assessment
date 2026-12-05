import { Inject, Injectable } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { APP_CONFIG, type AppConfig } from '../config/app-config';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export abstract class EmailSender {
  abstract send(message: EmailMessage): Promise<void>;
}

/**
 * Sends through SMTP. Locally that is Mailpit (http://localhost:8025), so emails are really delivered
 * and can be inspected; in production the same interface would wrap SES, SendGrid, etc.
 * EMAIL_FAILURE_RATE injects random failures to demonstrate the retry path.
 */
@Injectable()
export class SmtpEmailSender extends EmailSender {
  private readonly transporter;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    super();
    this.transporter = createTransport({
      host: config.email.smtpHost,
      port: config.email.smtpPort,
      secure: false,
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 10_000,
    });
  }

  async send(message: EmailMessage): Promise<void> {
    if (Math.random() < this.config.email.failureRate) {
      throw new Error('Simulated email provider failure (EMAIL_FAILURE_RATE)');
    }
    await this.transporter.sendMail({ from: this.config.email.from, ...message });
  }
}
