import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser, CurrentUser, OwnTransactions, Roles } from '../../common/auth';
import { hasFeature } from '../../common/features';
import { ZodPipe } from '../../common/zod';
import { AssistantService } from './assistant.service';

const chatSchema = z.object({
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(4000) }))
    .min(1).max(30)
    .refine((m) => m[0].role === 'user' && m[m.length - 1].role === 'user', 'المحادثة تبدأ وتنتهي برسالة من المستخدم'),
});

@Controller('assistant')
@Roles('sales_manager', 'supervisor', 'accountant', 'storekeeper')
export class AssistantController {
  constructor(private assistant: AssistantService) {}

  @Get('status')
  async status() {
    return { enabled: this.assistant.enabled, featureOn: await hasFeature('ai_assistant') };
  }

  @Post('chat')
  @OwnTransactions()
  chat(@Body(new ZodPipe(chatSchema)) b: z.infer<typeof chatSchema>, @CurrentUser() u: AuthUser, @Req() req: { ip?: string }) {
    return this.assistant.chat(u, req.ip, b.messages);
  }
}
