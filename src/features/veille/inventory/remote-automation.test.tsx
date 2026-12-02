import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {cleanup,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import i18n from '@/lib/i18n';
import {watchRpc} from '../api';
import {AutomationPolicyEditor} from './AutomationPolicyEditor';
import {automationLocales} from './automation-locales';
vi.mock('../api',()=>({watchRpc:vi.fn()}));
const legacy={enabled:false,glpi:true,network:false,transmit:false,interval_minutes:1440,timezone:'UTC',start_minute:0,end_minute:1440};
beforeEach(()=>{vi.clearAllMocks();vi.stubGlobal('ResizeObserver',class{observe(){}unobserve(){}disconnect(){}});vi.mocked(watchRpc).mockImplementation(async(name,args)=>name.endsWith('_save')?{revision:2,config:args.config,updated_at:null}:{revision:1,config:legacy,updated_at:null});});
afterEach(cleanup);
function mount(){render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><AutomationPolicyEditor tenant="fixture-tenant" actor="fixture-admin" collector="fixture-collector"/></QueryClientProvider>);}
it.each(['fr','en','ar','ary']as const)('requires explicit consent for the remote-only task in %s',async language=>{
 await i18n.changeLanguage(language);const t=automationLocales[language],user=userEvent.setup();mount();await user.click(screen.getByRole('button',{name:t.title}));const save=await screen.findByRole('button',{name:t.save});
 expect(screen.getByRole('checkbox',{name:t.remote})).not.toBeChecked();await user.click(screen.getByRole('checkbox',{name:t.enabled}));await user.click(screen.getByRole('checkbox',{name:t.glpi}));await user.click(screen.getByRole('checkbox',{name:t.remote}));expect(save).toBeDisabled();await user.click(screen.getByLabelText(t.confirm));await user.click(save);
 await waitFor(()=>expect(watchRpc).toHaveBeenCalledWith('watch_collector_automation_policy_save',expect.objectContaining({t:'fixture-tenant',collector:'fixture-collector',expected_revision:1,config:expect.objectContaining({enabled:true,glpi:false,network:false,remote:true,transmit:false})})));
 expect(vi.mocked(watchRpc).mock.calls.every(([name])=>name.startsWith('watch_collector_automation_policy'))).toBe(true);
});
it('resets consent when remote scheduling is selected after confirmation',async()=>{
 await i18n.changeLanguage('fr');const t=automationLocales.fr,user=userEvent.setup();mount();await user.click(screen.getByRole('button',{name:t.title}));await screen.findByRole('button',{name:t.save});await user.click(screen.getByLabelText(t.confirm));expect(screen.getByRole('button',{name:t.save})).toBeEnabled();await user.click(screen.getByRole('checkbox',{name:t.remote}));expect(screen.getByRole('button',{name:t.save})).toBeDisabled();
});
it('omits the optional remote flag when disabled so legacy clients keep accepting the policy',async()=>{
 await i18n.changeLanguage('en');const t=automationLocales.en,user=userEvent.setup();vi.mocked(watchRpc).mockImplementation(async(name,args)=>name.endsWith('_save')?{revision:2,config:args.config,updated_at:null}:{revision:1,config:{...legacy,remote:true},updated_at:null});mount();await user.click(screen.getByRole('button',{name:t.title}));await screen.findByRole('button',{name:t.save});await user.click(screen.getByRole('checkbox',{name:t.remote}));await user.click(screen.getByLabelText(t.confirm));await user.click(screen.getByRole('button',{name:t.save}));
 await waitFor(()=>expect(vi.mocked(watchRpc).mock.calls.filter(([name])=>name.endsWith('_save'))).toHaveLength(1));const [,args]=vi.mocked(watchRpc).mock.calls.find(([name])=>name.endsWith('_save'))!;expect(args.config).not.toHaveProperty('remote');
});
