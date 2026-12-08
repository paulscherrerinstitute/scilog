import { AbstractControl, ValidatorFn } from '@angular/forms';
import { Views } from '@model/views';

export function forbiddenNameValidator(nameRe: RegExp): ValidatorFn {
  return (control: AbstractControl): { [key: string]: any } | null => {
    const forbidden = nameRe.test(control.value);
    return forbidden ? { forbiddenName: { value: control.value } } : null;
  };
}

export function existingNameValidator(views: Views[]): ValidatorFn {
  return (control: AbstractControl): { [key: string]: any } | null => {
    const viewsForbidden = (view: Views) => view.name == control.value;
    const forbidden = views.some(viewsForbidden);
    // console.log(forbidden)
    // console.log(views)
    return forbidden ? { existingName: { value: control.value } } : null;
  };
}

export function ownerGroupMemberValidator(groups: string[]): ValidatorFn {
  return (control: AbstractControl): { [key: string]: any } | null => {
    const forbidden = !groups.includes(control.value);
    return forbidden ? { forbiddenGroup: { value: control.value } } : null;
  };
}

export function accessGroupsMemberValidator(groups: string[], chips: string[]): ValidatorFn {
  return (control: AbstractControl): { [key: string]: any } | null => {
    const groupEntriesForbidden = (chip: string) => !groups.includes(chip);
    const forbidden =
      (control.value != null && control.value !== '' && !groups.includes(control.value)) ||
      (chips.length > 0 && chips.some(groupEntriesForbidden));
    console.log(typeof control.value);
    console.log(control.value);
    console.log(chips);
    return forbidden ? { forbiddenGroup: { value: control.value } } : null;
  };
}
