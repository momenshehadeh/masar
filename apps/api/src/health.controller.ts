import { Controller, Get } from '@nestjs/common';
import { Public } from './common/auth';
import { getPool } from './common/db';

@Controller('health')
export class HealthController {
  @Public()
  @Get()
  async health() {
    await getPool().query('SELECT 1');
    return { status: 'ok', time: new Date().toISOString() };
  }
}
