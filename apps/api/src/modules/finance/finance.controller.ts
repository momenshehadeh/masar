import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../../common/auth';
import { ZodPipe } from '../../common/zod';
import {
  chequeActionSchema, expenseSchema, FinanceService, moneyAccountSchema, transferSchema, voidSchema,
} from './finance.service';

/** المالية: الصناديق والبنوك والتحويلات بينها، دفتر الشيكات، المصاريف. للمحاسب (والمالك دائماً). */
@Controller()
@Roles('accountant')
export class FinanceController {
  constructor(private svc: FinanceService) {}

  /** قائمة الصناديق والبنوك يحتاجها أيضاً من يسجّل سند صرف أو قبض */
  @Get('money-accounts')
  @Roles('accountant', 'storekeeper', 'sales_manager', 'supervisor')
  list(@Query('all') all?: string) {
    return this.svc.moneyAccounts(all === 'true');
  }

  @Get('money-accounts/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.moneyAccountGet(id);
  }

  @Get('money-accounts/:id/statement')
  statement(@Param('id', ParseUUIDPipe) id: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.moneyStatement(id, from || undefined, to || undefined);
  }

  @Post('money-accounts')
  create(@Body(new ZodPipe(moneyAccountSchema)) b: z.infer<typeof moneyAccountSchema>) {
    return this.svc.createMoneyAccount(b);
  }

  @Patch('money-accounts/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(moneyAccountSchema.partial())) b: Partial<z.infer<typeof moneyAccountSchema>>) {
    return this.svc.updateMoneyAccount(id, b);
  }

  @Get('money-transfers')
  transfers() {
    return this.svc.transfers();
  }

  @Post('money-transfers')
  transfer(@Body(new ZodPipe(transferSchema)) b: z.infer<typeof transferSchema>) {
    return this.svc.transfer(b);
  }

  @Get('cheques')
  cheques(@Query('direction') direction?: string, @Query('status') status?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.cheques({ direction: direction || undefined, status: status || undefined, from: from || undefined, to: to || undefined });
  }

  @Get('cheques-summary')
  chequeSummary() {
    return this.svc.chequeSummary();
  }

  @Post('cheques/:id/action')
  chequeAction(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(chequeActionSchema)) b: z.infer<typeof chequeActionSchema>) {
    return this.svc.chequeAction(id, b);
  }

  @Get('expense-categories')
  categories() {
    return this.svc.categories();
  }

  @Get('expenses')
  expenses(@Query('from') from?: string, @Query('to') to?: string, @Query('accountId') accountId?: string, @Query('repId') repId?: string) {
    return this.svc.expenses({ from: from || undefined, to: to || undefined, accountId: accountId || undefined, repId: repId || undefined });
  }

  @Get('expenses-summary')
  summary(@Query('from') from?: string, @Query('to') to?: string) {
    return this.svc.expenseSummary(from || undefined, to || undefined);
  }

  @Get('expenses/:id')
  expense(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.expense(id);
  }

  @Post('expenses')
  createExpense(@Body(new ZodPipe(expenseSchema)) b: z.infer<typeof expenseSchema>) {
    return this.svc.createExpense(b);
  }

  @Post('expenses/:id/void')
  voidExpense(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(voidSchema)) b: z.infer<typeof voidSchema>) {
    return this.svc.voidExpense(id, b.reason);
  }
}
