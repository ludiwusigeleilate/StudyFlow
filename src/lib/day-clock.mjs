import {inject,ref} from 'vue';
import {localDay} from './planner.mjs';
export const DAY_CLOCK='studyflow.localDay';
// One application clock updates all mounted views without remounting forms.
export function useToday(){return inject(DAY_CLOCK,ref(localDay()));}
