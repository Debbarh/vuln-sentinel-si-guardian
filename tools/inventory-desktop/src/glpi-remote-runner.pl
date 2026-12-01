# SPDX-License-Identifier: GPL-2.0-or-later
# Remote inventory adapter for the pinned upstream GLPI Agent runtime.
# Secrets arrive through stdin only. No remote registration/device-id file is written.
use strict;use warnings;use setup;use JSON::PP;use Digest::SHA qw(sha256_hex);
use GLPI::Agent::Config;use GLPI::Agent::Logger;use GLPI::Agent::Target::Local;
use GLPI::Agent::Task::Inventory;use GLPI::Agent::Task::RemoteInventory::Remote;
use GLPI::Agent::Tools qw(setRemoteForTools resetRemoteForTools);
{
 package CyberSkill::ReadOnlyWinrm;
 use parent 'GLPI::Agent::Task::RemoteInventory::Remote::Winrm';
 sub remoteStoreDeviceid {return 0;}
 sub loadRemoteUserHive {return;}
 sub unloadRemoteLoadedUserHives {return;}
}
{
 package CyberSkill::ReadOnlySsh;
 use parent 'GLPI::Agent::Task::RemoteInventory::Remote::Ssh';
 # The bundled Node SSH transport pins the public host key before authentication.
 # GLPI uses its normal read-only inventory commands over a private local bridge.
 use IO::Socket::INET;use MIME::Base64 qw(decode_base64);use JSON::PP;
 sub _read_exact {my($fh,$n)=@_;my $b='';while(length($b)<$n){my $r=read($fh,my $part,$n-length($b));die "bridge"unless $r;$b.=$part;}return $b;}
 sub _bridge {
  my($self,$command)=@_;my $socket=IO::Socket::INET->new(PeerAddr=>'127.0.0.1',PeerPort=>$self->{_cs_bridge}->{port},Proto=>'tcp',Timeout=>15)or die "bridge";
  binmode $socket;my $request=encode_json({token=>$self->{_cs_bridge}->{token},command=>$command});
  my $wire=pack('N',length($request)).$request;while(length($wire)){my $n=syswrite($socket,$wire);die "bridge"unless $n;substr($wire,0,$n,'');}
  my $size=unpack('N',_read_exact($socket,4));die "bridge"if $size>48*1024*1024;my $reply=decode_json(_read_exact($socket,$size));close $socket;return $reply;
 }
 sub _connect {return 1;}
 sub getRemoteFileHandle {my($self,%params)=@_;my $cmd=$params{command};if($params{file}){my $file=$params{file};$file=~s/'/'"'"'/g;$cmd="cat '$file'";}return unless defined $cmd;my $reply=$self->_bridge($cmd);return if $reply->{status};my $text=decode_base64($reply->{stdout});open my $fh,'<',\$text or return;return $fh;}
 sub _ssh2_exec_status {my($self,$cmd)=@_;return $self->_bridge($cmd)->{status};}
 sub disconnect {my($self)=@_;$self->_reset_cache();}
 sub getRemoteHostname {my($self)=@_;return $self->getRemoteFirstLine(command=>'hostname');}

}
my $code='remote_unavailable';my $remote;
my $ok=eval{
 die "invalid" unless @ARGV==2&&$ARGV[0]=~/^[a-f0-9-]{36}$/&&$ARGV[1]eq'remote';
 umask 0077;local $/;my $input=<STDIN>;die "invalid" unless defined($input)&&length($input)<=16384;
 my $data=decode_json($input);substr($input,0,length($input),"\0"x length($input));
 my $target=$data->{target};my $profile=$data->{profile};
 die "invalid" unless ref($target)eq'HASH'&&ref($profile)eq'HASH'&&$target->{protocol}=~/^(winrm|ssh)$/&&$target->{protocol}eq$profile->{protocol};
 my $host=$target->{address};die "invalid" unless defined($host)&&$host=~/^[0-9a-f:.]+$/&&$target->{port}=~/^[0-9]{1,5}$/;
 # Node validates the signed private-IP policy before invoking this fixed adapter.
 my $config=GLPI::Agent::Config->new(options=>{config=>'none',json=>1,debug=>0,'no-category'=>['license'],'scan-profiles'=>0,'scan-homedirs'=>0,'backend-collect-timeout'=>15,proxy=>'none',timeout=>10,'no-ssl-check'=>0});
 my $logger=GLPI::Agent::Logger->new(config=>$config);$logger->{backends}=[];
 my $scheme=$target->{protocol};my $urlhost=index($host,':')>=0?'['.$host.']':$host;
 if($scheme eq'winrm'){
  die "trust" unless $profile->{ca_pem}=~/\A(?:\s*-----BEGIN CERTIFICATE-----[A-Za-z0-9+\/=\s]+-----END CERTIFICATE-----\s*)+\z/&&length($profile->{ca_pem})<=8192;
  my $ca=$ENV{CS_GLPI_WORK}.'/remote-ca.pem';open my $fh,'>',$ca or die "trust";print $fh $profile->{ca_pem};close $fh;$config->{'ca-cert-file'}=$ca;
  $remote=GLPI::Agent::Task::RemoteInventory::Remote->new(url=>'winrm://'.$urlhost.':'.$target->{port}.'?mode=ssl',config=>$config,logger=>$logger,timeout=>10);
  die "dependency" unless ref($remote)eq'GLPI::Agent::Task::RemoteInventory::Remote::Winrm';bless $remote,'CyberSkill::ReadOnlyWinrm';
 }else{
  die "bridge" unless ref($data->{bridge})eq'HASH'&&$data->{bridge}->{port}=~/^[0-9]{1,5}$/&&$data->{bridge}->{token}=~/^[a-f0-9]{64}$/;
  $remote=GLPI::Agent::Task::RemoteInventory::Remote->new(url=>'ssh://'.$urlhost.':'.$target->{port}.'?mode=libssh2',config=>$config,logger=>$logger,timeout=>10);
  die "dependency" unless ref($remote)eq'GLPI::Agent::Task::RemoteInventory::Remote::Ssh';bless $remote,'CyberSkill::ReadOnlySsh';$remote->{_cs_bridge}=$data->{bridge};
 }
 $remote->user($profile->{username});$remote->pass($profile->{password});$remote->prepare();
 if($scheme eq'winrm'){
  my $client=$remote->{_winrm};$client->_setSSLOptions();$client->{ssl_set}=1;
  $client->{ua}->protocols_allowed(['https']);$client->{ua}->max_redirect(4);$client->{ua}->requests_redirectable([]);
  my $name=$target->{tls_name}||$host;
  $client->{ua}->ssl_opts(verify_hostname=>1,SSL_verify_mode=>1,SSL_verifycn_scheme=>'http',SSL_verifycn_name=>$name,SSL_hostname=>$name);
  my $identify=$client->identify();
  unless($identify){my $e=$client->lasterror()//'';$code=$e=~/(?:SSL|certificate|hostname)/i?'remote_tls':$e=~/401|403|auth/i?'remote_auth':'remote_unavailable';die "identify";}
  die "vendor" unless $identify->ProductVendor=~/microsoft/i;
 }else{
  unless($remote->_connect()){$code='remote_trust_or_auth';die "ssh";}
  die "identity" unless defined($remote->getRemoteFirstLine(command=>'id -u'));
 }
 my $name=$remote->getRemoteHostname();die "identity" unless defined($name)&&length($name);
 # Stable approved endpoint ID instead of upstream's write-back of a new device ID.
 my $id='cyber-skill-remote-'.$ARGV[0].'-'.$target->{id};$remote->deviceid(deviceid=>$id);
 my $task=GLPI::Agent::Task::Inventory->new(target=>GLPI::Agent::Target::Local->new(path=>'-',json=>1,basevardir=>$setup{vardir}),deviceid=>$id,logger=>$logger,datadir=>$setup{datadir},config=>$config);
 $task->{nochecksum}=1;$task->setRemote($remote->protocol());setRemoteForTools($remote);$task->run();resetRemoteForTools();$remote->disconnect();1;
};
if(!$ok){eval{$remote->disconnect()if $remote;resetRemoteForTools();};print STDERR "$code\n";exit 1;}
