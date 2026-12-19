// An error the visitor's page knows how to word.
export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}
