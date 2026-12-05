import { Module } from '@nestjs/common';
import { OutboxModule } from '../outbox/outbox.module';
import { EmailSender, SmtpEmailSender } from './email-sender';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [OutboxModule],
  providers: [NotificationsService, { provide: EmailSender, useClass: SmtpEmailSender }],
  exports: [NotificationsService],
})
export class NotificationsModule {}
