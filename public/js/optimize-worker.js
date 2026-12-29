// Plans an upgrade in the background, so the page keeps responding while hundreds of hives are compared.
import { predictHive, setBadgeData } from './forecast.js';
import { attachUserGear, solveUpgrade } from './solver.js';

onmessage = ({ data: { o, ctx, badges, account, gear, earlier, from, scratch } }) => {
  setBadgeData(badges);
  // Honey hives are compared by the honey estimate, attack and RBC hives by points.
  const honey = ['red', 'blue', 'white'].includes(o.profile);
  const value = honey ? (build) => predictHive(build, { ...account, range: false }).hourly : (build) => build.points;
  const attach = (layout) => attachUserGear(layout, gear, ctx.beequips);
  const plan = solveUpgrade(o, ctx, value, {
    ownGear: { gear, attach },
    earlier,
    from,
    scratch,
    slack: honey ? 0.02 : 0
  });
  postMessage({ plan, value: value(plan) });
};
