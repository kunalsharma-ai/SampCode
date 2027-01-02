# Panel logos

The real logos of the three research panels, copied unchanged (only trimmed and resized to 112 px high) from
their own repositories on 2027-01-02:

| File         | Source                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------ |
| `t2o-logo.*` | kunalsharma-ai/turn2opinion `Project/frontend-1/public/images/brand/turn2opinion-logo.png`       |
| `mfr-logo.*` | kunalsharma-ai/MFR `Project/frontend-1/public/images/brand/myfrequentrewards-logo.png`           |
| `mho-logo.*` | kunalsharma-ai/MHO `Project/frontend-1/public/mho-sections/patient/images/brand/mho-logo@2x.png` |

`scripts/copy-fonts.mjs` copies them to `public/survey-brands/` of the runtime, studio and phone apps. Emails use
the PNG files from the runtime (`RUNTIME_BASE_URL/survey-brands/<panel>-logo.png`), since many mail apps cannot
show WebP. When a panel changes its logo, replace the files here.
