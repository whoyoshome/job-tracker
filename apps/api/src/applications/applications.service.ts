import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  applicationNotFoundMessage,
  EMPTY_UPDATE_MESSAGE,
  SALARY_CURRENCY_REQUIRED_MESSAGE,
} from './application.constants';
import { Application } from './application.model';
import {
  type ApplicationListResponseDto,
  type ApplicationResponseDto,
  toApplicationResponse,
} from './dto/application-response.dto';
import type { CreateApplicationDto } from './dto/create-application.dto';
import type { ListApplicationsQueryDto } from './dto/list-applications-query.dto';
import type { UpdateApplicationDto } from './dto/update-application.dto';

/**
 * CRUD on applications. Business rules that the DTOs cannot express live
 * here: "an amount needs a currency" (on PATCH it depends on the stored row)
 * and "a PATCH must change at least one field". PATCH uses no transaction
 * or lock: concurrent updates are out of scope (PR 3).
 */
@Injectable()
export class ApplicationsService {
  constructor(
    @Inject(Application) private readonly applications: typeof Application,
  ) {}

  async create(dto: CreateApplicationDto): Promise<ApplicationResponseDto> {
    assertCurrencyForAmount(dto.salaryExpectation, dto.salaryCurrency);
    // Undefined values (such as an omitted status) are left out of the
    // INSERT, so the database DEFAULT applies.
    const application = await this.applications.create({
      company: dto.company,
      role: dto.role,
      source: dto.source,
      status: dto.status,
      appliedAt: dto.appliedAt,
      followUpAt: dto.followUpAt,
      contactName: dto.contactName,
      contactUrl: dto.contactUrl,
      salaryExpectation: toDecimalNumber(dto.salaryExpectation),
      salaryCurrency: dto.salaryCurrency,
      notes: dto.notes,
    });
    return toApplicationResponse(application);
  }

  async findAll({
    status,
  }: ListApplicationsQueryDto): Promise<ApplicationListResponseDto> {
    const applications = await this.applications.findAll({
      where: status === undefined ? {} : { status },
      order: [
        ['appliedAt', 'DESC'],
        ['id', 'DESC'],
      ],
    });
    return { items: applications.map(toApplicationResponse) };
  }

  async findOne(id: number): Promise<ApplicationResponseDto> {
    return toApplicationResponse(await this.findModel(id));
  }

  /**
   * Omitted fields keep their stored value; an explicit null clears a
   * nullable field (the DTO already rejects null for required ones). The
   * amount rule is checked on the merged state, so it covers a new amount
   * without a currency, removing the currency of a row with an amount, and
   * setting an amount on a row without a currency.
   */
  async update(
    id: number,
    dto: UpdateApplicationDto,
  ): Promise<ApplicationResponseDto> {
    // Checked before the lookup: PATCH {} on a missing id is a 400.
    if (!Object.values(dto).some((value) => value !== undefined)) {
      throw new BadRequestException([EMPTY_UPDATE_MESSAGE]);
    }

    const application = await this.findModel(id);
    const { salaryExpectation, ...changes } = definedOnly(dto);
    application.set(changes);
    if (salaryExpectation !== undefined) {
      application.set('salaryExpectation', toDecimalNumber(salaryExpectation));
    }
    assertCurrencyForAmount(
      application.salaryExpectation,
      application.salaryCurrency,
    );

    await application.save();
    return toApplicationResponse(application);
  }

  async remove(id: number): Promise<void> {
    const deleted = await this.applications.destroy({ where: { id } });
    if (deleted === 0) {
      throw new NotFoundException(applicationNotFoundMessage(id));
    }
  }

  private async findModel(id: number): Promise<Application> {
    const application = await this.applications.findByPk(id);
    if (application === null) {
      throw new NotFoundException(applicationNotFoundMessage(id));
    }
    return application;
  }
}

/** An amount, in the request or in the merged row, requires a currency. */
function assertCurrencyForAmount(
  amount: string | number | null | undefined,
  currency: string | null | undefined,
): void {
  const hasAmount = amount !== null && amount !== undefined;
  const hasCurrency = currency !== null && currency !== undefined;
  if (hasAmount && !hasCurrency) {
    throw new BadRequestException([SALARY_CURRENCY_REQUIRED_MESSAGE]);
  }
}

/**
 * The single conversion of the amount for the database (D7). Sequelize
 * types the parameter from the JavaScript number (Int, BigInt or
 * Numeric(30, scale)); every value the DTO pattern accepts round-trips
 * exactly. null and undefined are kept: null clears the amount, undefined
 * leaves it out.
 */
function toDecimalNumber(value: string | null): number | null;
function toDecimalNumber(
  value: string | null | undefined,
): number | null | undefined;
function toDecimalNumber(
  value: string | null | undefined,
): number | null | undefined {
  if (value === undefined || value === null) return value;
  return Number(value);
}

/** The own properties of `source` whose value is not undefined. */
function definedOnly<T extends object>(source: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key in source) {
    if (!Object.hasOwn(source, key)) continue;
    const value = source[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}
