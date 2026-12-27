import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthGuard, TenantTransactionInterceptor } from './common/auth';
import { AllExceptionsFilter } from './common/filter';
import { AccountingController } from './modules/accounting/accounting.controller';
import { ClosingController } from './modules/accounting/closing';
import { PayrollController, PayrollService } from './modules/hr/payroll';
import { VehiclesController } from './modules/vehicles/vehicles';
import { PostingService } from './modules/accounting/posting.service';
import { AssistantController } from './modules/assistant/assistant.controller';
import { AssistantService } from './modules/assistant/assistant.service';
import { AuthController } from './modules/auth/auth.controller';
import { CatalogController } from './modules/catalog/catalog.controller';
import { CustomersController } from './modules/customers/customers.controller';
import { EInvoiceController } from './modules/einvoice/einvoice.controller';
import { EInvoiceCronController } from './modules/einvoice/einvoice-cron.controller';
import { EInvoiceService } from './modules/einvoice/einvoice.service';
import { FinanceController } from './modules/finance/finance.controller';
import { FinanceService } from './modules/finance/finance.service';
import { PurchasesController } from './modules/purchases/purchases.controller';
import { PurchasesService } from './modules/purchases/purchases.service';
import { RepController } from './modules/rep/rep.controller';
import { ReportsController } from './modules/reports/reports.controller';
import { InvoicesService } from './modules/sales/invoices.service';
import { PaymentsService } from './modules/sales/payments.service';
import { ReturnsService } from './modules/sales/returns.service';
import { SalesController } from './modules/sales/sales.controller';
import { PromotionsController } from './modules/sales/promotions';
import { OrdersController } from './modules/sales/orders';
import { InvoiceAdminController } from './modules/sales/invoice-admin.controller';
import { InvoiceAdminService } from './modules/sales/invoice-admin.service';
import { StockDocsService } from './modules/stock/stock-docs.service';
import { StockReportsService } from './modules/stock/stock-reports.service';
import { StockController } from './modules/stock/stock.controller';
import { StockService } from './modules/stock/stock.service';
import { UploadsController } from './modules/uploads/uploads.controller';
import { UsersController } from './modules/users/users.controller';
import { HealthController } from './health.controller';

@Module({
  controllers: [
    HealthController, AuthController, UsersController, CatalogController, CustomersController, StockController, SalesController,
    RepController, AccountingController, ReportsController, EInvoiceController, EInvoiceCronController, UploadsController, AssistantController,
    PurchasesController, FinanceController, ClosingController, VehiclesController, PayrollController, PromotionsController, OrdersController, InvoiceAdminController,
  ],
  providers: [
    PostingService, StockService, StockDocsService, StockReportsService, InvoicesService, InvoiceAdminService, ReturnsService, PaymentsService, EInvoiceService, AssistantService, PurchasesService, FinanceService, PayrollService,
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: TenantTransactionInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
