import { HttpStatus } from '@nestjs/common';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { ApplicationsController } from './applications.controller';
import type { ApplicationsService } from './applications.service';
import type { CreateApplicationDto } from './dto/create-application.dto';
import type { UpdateApplicationDto } from './dto/update-application.dto';

describe('ApplicationsController', () => {
  const service = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const controller = new ApplicationsController(
    service as unknown as ApplicationsService,
  );
  const response = { id: 7 };

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('create delegates the body', async () => {
    const dto = { company: 'Acme' } as CreateApplicationDto;
    service.create.mockResolvedValue(response);

    await expect(controller.create(dto)).resolves.toBe(response);
    expect(service.create).toHaveBeenCalledWith(dto);
  });

  it('findAll delegates the query', async () => {
    service.findAll.mockResolvedValue({ items: [] });

    await expect(controller.findAll({ status: 'offer' })).resolves.toEqual({
      items: [],
    });
    expect(service.findAll).toHaveBeenCalledWith({ status: 'offer' });
  });

  it('findOne passes the numeric id', async () => {
    service.findOne.mockResolvedValue(response);

    await expect(controller.findOne({ id: 7 })).resolves.toBe(response);
    expect(service.findOne).toHaveBeenCalledWith(7);
  });

  it('update passes the id and the body', async () => {
    const dto = { notes: 'call back' } as UpdateApplicationDto;
    service.update.mockResolvedValue(response);

    await expect(controller.update({ id: 7 }, dto)).resolves.toBe(response);
    expect(service.update).toHaveBeenCalledWith(7, dto);
  });

  it('remove passes the id and answers 204', async () => {
    service.remove.mockResolvedValue(undefined);

    await expect(controller.remove({ id: 7 })).resolves.toBeUndefined();
    expect(service.remove).toHaveBeenCalledWith(7);
    const handler: unknown = Object.getOwnPropertyDescriptor(
      ApplicationsController.prototype,
      'remove',
    )?.value;
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler as object)).toBe(
      HttpStatus.NO_CONTENT,
    );
  });
});
