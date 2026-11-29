export enum ExitCode {
  Success = 0,
  GeneralError = 1,
  Misuse = 2, // Command line usage error
  NotFound = 3,
  ValidationError = 4,
  UpdateBlocked = 5,
}
