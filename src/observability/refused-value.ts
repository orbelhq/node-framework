import { HIDDEN } from "./json-line.ts";

/** What Node.js cannot convert, when it does not quote the value. */
const CONVERSIONS = [
  "undefined or null to object",
  "object to primitive value",
  "a Symbol value to a (?:string|number)",
  "a BigInt value to a number",
];

/** What Node.js writes before the value that it refuses. */
const BEFORE = [
  "Unexpected (?:token|identifier) ",
  `Cannot convert (?!(?:${CONVERSIONS.join("|")})$)`,
  "Cannot add property ",
  "Cannot use 'in' operator to search for ",
  " (?:on|of) (?:string|number|boolean|bigint) ",
  "Invalid [A-Za-z ]{1,40}: ",
  "Invalid unit argument ",
  "Iterator value ",
  "Object prototype may only be an Object or null: ",
  "Failed to parse URL from ",
  " includes credentials: ",
  "Unknown encoding: ",
  "The MIME syntax for ",
  " must be a valid HTTP token ",
  "\\. Received ",
  '\\bstring (?=")',
  " must be (?:a function|an object|either a function or undefined): ",
  'Protocol (?=")',
];

/** What it writes after the value. */
const AFTER = [
  " is an invalid header (?:name|value)",
  " is not a valid HTTP method",
  " encoding is not supported",
  " out of range for [A-Za-z.]{1,80} options property ",
  " could not be cloned",
  " is not an accepted type",
  " is not a valid enum value",
];

const VALUE_AT_THE_END = new RegExp(`(${BEFORE.join("|")}).*`, "s");
const VALUE_AT_THE_START = new RegExp(`^.*(?=${AFTER.join("|")})`, "s");

/** Node.js quotes what it refuses, which can come from a client. */
export function withoutRefusedValue(message: string): string {
  return message
    .replace(VALUE_AT_THE_START, HIDDEN)
    .replace(VALUE_AT_THE_END, `$1${HIDDEN}`);
}
