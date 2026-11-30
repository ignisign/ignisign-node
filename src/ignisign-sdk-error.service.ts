import {IGNISIGN_ERROR_CODES} from "@ignisign/public";

import {IgnisignSdkExecutionContext} from "./ignisign-sdk.models";

const ERRORS_WARN : IGNISIGN_ERROR_CODES[] = [];
const IGNISIGN_ERROR_TEXT = "IGNISIGN SDK EXCEPTION"

const SENSITIVE_KEYS = ['apiKey', 'appSecret', 'secret', 'token', 'jwtToken', 'authorization', 'password', 'privateKey', 'client_secret', 'verificationToken', 'code_verifier', 'codeVerifier'];

const isSensitiveKey = (key: string): boolean => {
  const lowerKey = key.toLowerCase();
  return SENSITIVE_KEYS.some(sensitiveKey => lowerKey.includes(sensitiveKey.toLowerCase()));
};

const shouldTraverse = (value: any): boolean => {
  if (value === null || typeof value !== 'object')
    return false;
  if (value instanceof Date || Buffer.isBuffer(value))
    return false;
  // Streams and sockets (HTTP errors) are not walked.
  if (typeof value.pipe === 'function')
    return false;
  return true;
};

// Returns a redacted copy; never mutates the input. Dates and Buffers are left as-is.
// Other objects, including class instances, are copied so sensitive own keys are removed.
// Cycles are cut. __proto__ / constructor / prototype keys are dropped.
const sanitizeContext = (context: any, seen: WeakSet<object> = new WeakSet()): any => {
  if (!shouldTraverse(context))
    return context;

  if (seen.has(context))
    return '[Circular]';
  seen.add(context);

  if (Array.isArray(context))
    return context.map((item) => sanitizeContext(item, seen));

  const sanitized: any = {};

  // Error name/message are not own enumerable keys; keep them so the context stays useful.
  if (context instanceof Error) {
    sanitized.name    = context.name;
    sanitized.message = context.message;
  }

  for (const key of Object.keys(context)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype')
      continue;
    if (isSensitiveKey(key))
      sanitized[key] = '[REDACTED]';
    else
      sanitized[key] = sanitizeContext(context[key], seen);
  }

  return sanitized;
};

const getTimestampString = () => {
  const pad     = (num) => num < 10 ? '0' + num : num;

  const date    = new Date();
  const dateUtc = new Date(date.getTime() + (date.getTimezoneOffset() * 60000));
  
  const year    = dateUtc.getUTCFullYear();
  const month   = pad(dateUtc.getUTCMonth() + 1); // Months are 0 based, so we need to add 1
  const day     = pad(dateUtc.getUTCDate());
  const hour    = pad(dateUtc.getUTCHours());
  const minutes = pad(dateUtc.getUTCMinutes());
  const seconds = pad(dateUtc.getUTCSeconds());
  
  const offset  = -date.getTimezoneOffset();
  const sign    = offset < 0 ? '-' : '+';
  const offsetHours   = pad(Math.abs(Math.floor(offset / 60)));
  const offsetMinutes = pad(Math.abs(offset % 60));
  
  const formattedDate = `${year}-${month}-${day} ${hour}:${minutes}:${seconds} ${sign}${offsetHours}${offsetMinutes}`;
  
  return formattedDate;
}

const logError = ( code : IGNISIGN_ERROR_CODES, context : object = {}, stack: string = "", execContext: IgnisignSdkExecutionContext) => {

  const timestamp = getTimestampString();
  const isWarn    = ERRORS_WARN.includes(code);

  if(isWarn && !execContext?.displayWarning)
    return;

  const msgTitle  = ERRORS_WARN.includes(code) ? 'WARN' : 'ERROR';

  const errorHeaderMessage = `[${IGNISIGN_ERROR_TEXT} ${msgTitle}] [ ${timestamp} | ${code} ]`;

  console.error(errorHeaderMessage)

  let sanitizedContext = sanitizeContext(context);

  if(execContext){
    if(!sanitizedContext)
      sanitizedContext = {};

    sanitizedContext['execContext'] = {
      appId: execContext.appId,
      appEnv: execContext.appEnv,
    };
  }

  if(sanitizedContext && Object.keys(sanitizedContext).length !== 0)
    console.error("* Context: ", sanitizedContext);
  
  if(stack && stack.length !== 0)
    console.error("* Stack: ", stack);
}


export const createIgnisignSdkError = (code : IGNISIGN_ERROR_CODES, context : object = {}, stack: string = "",execContext: IgnisignSdkExecutionContext): Error => {

  const ignisignError = IGNISIGN_ERROR_CODES[code];

  if(!ignisignError)
    return new Error('A Ignisign error occurred without a known error:' + code);

  logError(code, context, stack, execContext);

  const e: any = new Error(`${IGNISIGN_ERROR_TEXT}: ${ignisignError}`)

  if(stack && stack.length)
    e.stack = stack;

  e.context = sanitizeContext(context);
  e.code = code
  return e;
}



export const createIgnisignSdkErrorFromHttp = async (error: any, execContext: IgnisignSdkExecutionContext): Promise<Error> => {

  const isObject = (val) => val instanceof Object;

  if( error.response ){
    const errorData = error.response.data;

    let code;
    if(errorData && errorData.code)
      code = errorData.code;

    if(!code || !IGNISIGN_ERROR_CODES[code])
      return error;

    const context = errorData || {};

    context['execContext'] = execContext;
    if(errorData.message)
      context['message'] = isObject(errorData.message) ?
        JSON.stringify(errorData.message):
        errorData.message;

    const stack = errorData.stack || "";

    return createIgnisignSdkError(code as IGNISIGN_ERROR_CODES, context, stack, execContext);
  }
  return error;
}

