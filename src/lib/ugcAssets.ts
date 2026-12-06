import ananyaPortrait from '../assets/images/ugc_creator_ananya_1796525046491.jpg';
import priyaPortrait from '../assets/images/ugc_creator_priya_1796525047331.jpg';
import meeraPortrait from '../assets/images/ugc_creator_meera_1796525048148.jpg';
import kavyaPortrait from '../assets/images/ugc_creator_kavya_1796525048899.jpg';
import serumCloseup from '../assets/images/ugc_product_serum_closeup_1796525049399.jpg';
import skincareFlatlay from '../assets/images/ugc_product_skincare_flatlay_1796525049697.jpg';
import type { UgcCreatorPersona } from './ugcWorkflow';

export const UGC_CREATOR_PORTRAITS: Record<UgcCreatorPersona['id'], string> = {
  ananya: ananyaPortrait,
  priya: priyaPortrait,
  meera: meeraPortrait,
  kavya: kavyaPortrait,
};

export const UGC_PRODUCT_CUTAWAYS: Record<'serum' | 'flatlay', { label: string; url: string }> = {
  serum: {
    label: 'Amber Serum Dropper Close-Up',
    url: serumCloseup,
  },
  flatlay: {
    label: 'Daily Skincare Routine Flatlay',
    url: skincareFlatlay,
  },
};
