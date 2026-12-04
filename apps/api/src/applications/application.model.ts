import {
  type CreationOptional,
  DataTypes,
  type InferAttributes,
  type InferCreationAttributes,
  Model,
  type Sequelize,
} from 'sequelize';
import type {
  ApplicationSource,
  ApplicationStatus,
} from './application.constants';

/**
 * A job application, mapped to dbo.applications (migration
 * 20261203000000-create-applications). The migration owns the schema: never
 * call sync().
 *
 * Fields use `declare`: with target ES2023, useDefineForClassFields is true,
 * and a class field (even without an initializer) would create an own
 * property that hides Sequelize's attribute accessors.
 */
export class Application extends Model<
  InferAttributes<Application>,
  InferCreationAttributes<Application>
> {
  declare id: CreationOptional<number>;
  declare company: string;
  declare role: string;
  declare source: ApplicationSource;
  /** Omitted on create: the database DEFAULT sets 'applied'. */
  declare status: CreationOptional<ApplicationStatus>;
  /** Calendar date 'YYYY-MM-DD', never a Date. */
  declare appliedAt: string;
  declare followUpAt: CreationOptional<string | null>;
  declare contactName: CreationOptional<string | null>;
  declare contactUrl: CreationOptional<string | null>;
  /** DECIMAL(12, 2): the driver reads and writes it as a number. */
  declare salaryExpectation: CreationOptional<number | null>;
  declare salaryCurrency: CreationOptional<string | null>;
  declare notes: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

/**
 * Initializes the model on the given Sequelize instance and returns it, so it
 * can be used as a Nest provider factory.
 *
 * - `id`: primaryKey is required by findByPk, save() and destroy();
 *   autoIncrement leaves it out of the INSERT, as the IDENTITY column needs
 *   (without it, Sequelize sends id = NULL and SQL Server fails with 544).
 * - No attribute declares allowNull, defaultValue, validators or hooks:
 *   allowNull: false is a Sequelize validator and would reject an omitted
 *   status before the database DEFAULT applies. Nullability is enforced by
 *   the TypeScript types, the DTOs and the NOT NULL columns.
 * - tableName is explicit so it does not depend on pluralization rules.
 */
export function initApplicationModel(sequelize: Sequelize): typeof Application {
  Application.init(
    {
      id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
      company: { type: DataTypes.STRING(200) },
      role: { type: DataTypes.STRING(200) },
      source: { type: DataTypes.STRING(20) },
      status: { type: DataTypes.STRING(20) },
      appliedAt: { type: DataTypes.DATEONLY },
      followUpAt: { type: DataTypes.DATEONLY },
      contactName: { type: DataTypes.STRING(200) },
      contactUrl: { type: DataTypes.STRING(2048) },
      salaryExpectation: { type: DataTypes.DECIMAL(12, 2) },
      salaryCurrency: { type: DataTypes.CHAR(3) },
      notes: { type: DataTypes.TEXT },
      createdAt: { type: DataTypes.DATE },
      updatedAt: { type: DataTypes.DATE },
    },
    {
      sequelize,
      modelName: 'Application',
      tableName: 'applications',
      underscored: true,
      timestamps: true,
    },
  );
  return Application;
}
