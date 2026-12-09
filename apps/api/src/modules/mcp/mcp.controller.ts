import { Body, Controller, Delete, Get, Param, Post, Query, Req } from '@nestjs/common'
import type { Request } from 'express'
import type { AdminSessionPayload } from '../../common/auth/admin-session.util'
import { McpTokenService } from './mcp-token.service'
import { TelegramService } from '../telegram/telegram.service'

type AdminRequest = Request & { adminUser?: AdminSessionPayload }

@Controller('admin/mcp')
export class McpController {
  constructor(
    private readonly mcpTokens: McpTokenService,
    private readonly telegram: TelegramService,
  ) {}

  @Get('tokens')
  list(@Query('storeId') storeId: string, @Req() req: AdminRequest) {
    return this.mcpTokens.list(storeId || req.adminUser?.storeId || 'splaro', req.adminUser)
  }

  @Post('tokens')
  async create(
    @Query('storeId') storeId: string,
    @Body() body: { name?: string; scopes?: string[] },
    @Req() req: AdminRequest,
  ) {
    const sid = storeId || req.adminUser?.storeId || 'splaro'
    const created = await this.mcpTokens.create(sid, body ?? {}, req.adminUser)
    // Also hand the token to the admin's own Telegram, with a copy button.
    const email = req.adminUser?.email
    const telegram = email
      ? await this.telegram
          .sendMcpTokenForAdmin(sid, email, {
            name: created.name,
            token: created.token,
            connectUrl: created.connectUrl,
            scopes: created.scopes,
          })
          .catch((err: unknown) => ({
            delivered: false,
            reason: err instanceof Error ? err.message : 'Telegram send failed',
          }))
      : { delivered: false, reason: 'No admin email on this session' }
    return { ...created, telegramDelivered: telegram.delivered, telegramReason: telegram.reason ?? null }
  }

  @Delete('tokens/:id')
  revoke(@Param('id') id: string, @Req() req: AdminRequest) {
    return this.mcpTokens.revoke(id, req.adminUser)
  }
}
