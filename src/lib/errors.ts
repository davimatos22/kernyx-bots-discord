// Erros "esperados" da aplicação. A mensagem (userMessage) é segura para
// mostrar ao usuário. Qualquer outro erro é tratado como interno: o usuário
// vê apenas uma mensagem genérica com um código para o suporte.

class AppError extends Error {
  readonly userMessage: string;

  constructor(userMessage: string, options?: { cause?: unknown }) {
    super(userMessage, options);
    this.name = new.target.name;
    this.userMessage = userMessage;
  }
}

/** Dados inválidos enviados pelo usuário/administrador. */
export class ValidationError extends AppError {}

/** Algo que não existe (produto, pedido, categoria...). */
export class NotFoundError extends AppError {}

/** Usuário sem permissão para a ação. */
export class PermissionError extends AppError {
  constructor(userMessage = "🔒 Você não tem permissão para fazer isso.") {
    super(userMessage);
  }
}

/** Regra de negócio impedindo a ação (ex.: sem estoque). */
export class BusinessRuleError extends AppError {}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
