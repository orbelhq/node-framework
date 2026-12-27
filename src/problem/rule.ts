/** An error for a rule of Orbel that the code of the project broke, and that its message names. */
export class BrokenRule extends TypeError {
  override readonly name = 'BrokenRule';
}
