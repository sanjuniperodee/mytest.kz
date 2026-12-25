import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AdminGuard } from '../../common/guards/admin.guard';
import { AdminHealthService } from './services/admin-health.service';

@Controller('admin/health-summary')
@UseGuards(AuthGuard('jwt'), AdminGuard)
export class AdminHealthController {
  constructor(private readonly health: AdminHealthService) {}

  @Get()
  summary() {
    return this.health.summary();
  }
}
