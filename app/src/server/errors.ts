export class ActionError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export const fail = (message: string): never => {
  throw new ActionError(message);
};
