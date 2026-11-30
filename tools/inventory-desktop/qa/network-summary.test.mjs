import {expect,it} from 'vitest';
import {parse} from 'lossless-json';
import {summarizeNetworkReport} from '../shared/network-report-summary.ts';
it('shows observed hostname and chassis without multiplying devices by ports or ARP mappings',()=>{
 const device=summarizeNetworkReport(parse('{"format":"cyber-skill-snmp-info-1","source":"netdisco-snmp-info","target":"192.168.10.2","values":{"name":"Fixture gateway","e_class":{"1":3,"2":10},"e_model":{"1":"FGT_400E","2":"PORT"},"i_name":{"1":"port1"},"interfaces":{"1":"port1"},"at_index":{"1.2":"1"},"at_netaddr":{"1.2":"192.168.10.3"}}}'));
 expect(device).toMatchObject({name:'Fixture gateway',model:'FGT_400E',target:'192.168.10.2',interfaceCount:1,arpCount:1});
});
it('never guesses a missing name from a module and ignores redacted or malformed metadata',()=>{
 expect(summarizeNetworkReport({format:'cyber-skill-snmp-info-1',source:'netdisco-snmp-info',values:{name:' ',model:{data:'binary'},vendor:'[REDACTED]',e_class:{1:10},e_name:{1:'PORT'}}})).toMatchObject({name:null,model:null,manufacturer:null});
 expect(summarizeNetworkReport({content:{hardware:{name:'GLPI'}}})).toBeNull();
});
