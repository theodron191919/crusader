require('dotenv').config();
const fs=require('node:fs');
const {Client,GatewayIntentBits,Partials,SlashCommandBuilder,PermissionFlagsBits,ButtonBuilder,ButtonStyle,ContainerBuilder,MediaGalleryBuilder,MediaGalleryItemBuilder,SeparatorBuilder,SeparatorSpacingSize,SectionBuilder,TextDisplayBuilder,ActionRowBuilder,MessageFlags}=require('discord.js');
if(!process.env.DISCORD_TOKEN||!process.env.CLIENT_ID){console.error('Missing DISCORD_TOKEN or CLIENT_ID.');process.exit(1);}
const client=new Client({intents:[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMembers,GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent],partials:[Partials.Channel]});

// Role IDs are the source of staff command access. Add future commands to COMMAND_ACCESS.
const ROLES={
 owner:'1578903614850605106',
 directive:'1578903945575669790',
 shr:'1578904245015683082',
 hr:'1578904606791176233',
 admin:'1578904869832626247',
 gameStaff:'1579105161027133501'
};
const ROLE_GROUPS={
 owner:[ROLES.owner],
 directive:[ROLES.owner,ROLES.directive],
 shr:[ROLES.owner,ROLES.directive,ROLES.shr],
 hr:[ROLES.owner,ROLES.directive,ROLES.shr,ROLES.hr],
 admin:[ROLES.owner,ROLES.directive,ROLES.shr,ROLES.hr,ROLES.admin],
 gameStaff:[ROLES.owner,ROLES.directive,ROLES.shr,ROLES.hr,ROLES.admin,ROLES.gameStaff]
};
const STAFF_RANK_ORDER=[ROLES.owner,ROLES.directive,ROLES.shr,ROLES.hr,ROLES.admin,ROLES.gameStaff];
const INFRACTION_ROLES={
 strike:['1579169500291399812','1579169842257465344','1579169893507530833'],
 warning:['1579169493912002691','1579169512920580207','1579169473032888491'],
 investigation:'1579169984788172850'
};
const INFRACTION_CHANNEL_ID='1578552171346010284';
const COMMAND_ACCESS={
 ban:ROLE_GROUPS.shr,
 softban:ROLE_GROUPS.shr,
 kick:ROLE_GROUPS.hr,
 warn:ROLE_GROUPS.hr,
 timeout:ROLE_GROUPS.hr,
 emojiadd:ROLE_GROUPS.owner,
 emojilist:ROLE_GROUPS.gameStaff,
 promote:ROLE_GROUPS.hr,
 infract:ROLE_GROUPS.hr,
 caselogs:ROLE_GROUPS.hr,
 ssuvote:ROLE_GROUPS.directive,
 ssustart:ROLE_GROUPS.directive,
 ssd:ROLE_GROUPS.directive,
 erlcAdmin:ROLE_GROUPS.directive,
 erlcUnadmin:ROLE_GROUPS.directive,
 erlcBan:[...ROLE_GROUPS.hr,ROLES.admin],
 erlcBasic:ROLE_GROUPS.gameStaff
};
function canRunCommand(member,command){
 const allowed=COMMAND_ACCESS[command];
 return !!(member&&allowed&&member.roles&&member.roles.cache&&allowed.some(id=>member.roles.cache.has(id)));
}
async function getApplicationEmojiPool(){
 const emojis=await client.application.emojis.fetch();
 return [...emojis.values()];
}

// Lightweight JSON persistence avoids native SQLite build requirements on hosting panels.
const WARNINGS_FILE='warnings.json';
let warnings=[];
try{if(fs.existsSync(WARNINGS_FILE)){warnings=JSON.parse(fs.readFileSync(WARNINGS_FILE,'utf8'));if(!Array.isArray(warnings))warnings=[];}}catch(e){console.error('Could not read warnings.json; starting with an empty warning list.',e);}
const db={prepare(){return{run(guild_id,user_id,moderator_id,reason,created_at){warnings.push({id:warnings.length?Math.max(...warnings.map(w=>Number(w.id)||0))+1:1,guild_id,user_id,moderator_id,reason,created_at});fs.writeFileSync(WARNINGS_FILE,JSON.stringify(warnings,null,2));}};}};
const SSU_VOTES_FILE='ssu-votes.json';
let ssuVotes={};
try{if(fs.existsSync(SSU_VOTES_FILE)){ssuVotes=JSON.parse(fs.readFileSync(SSU_VOTES_FILE,'utf8'));if(!ssuVotes||typeof ssuVotes!=='object'||Array.isArray(ssuVotes))ssuVotes={};}}catch(e){console.error('Could not read ssu-votes.json; starting with empty SSU votes.',e);}
function saveSsuVotes(){fs.writeFileSync(SSU_VOTES_FILE,JSON.stringify(ssuVotes,null,2));}
async function refreshSsuVoteMessage(record){
 const channel=await client.channels.fetch(record.channelId);
 if(!channel||!channel.isTextBased()||!channel.messages)throw new Error('SSU vote channel unavailable');
 const message=await channel.messages.fetch(record.messageId);
 const components=message.components.map(component=>component.toJSON());
 const container=components.find(component=>component.type===17);
 if(!container)throw new Error('SSU vote container missing');
 const voteDisplay=container.components.find(component=>component.type===10&&component.content&&component.content.includes('**Votes:**'));
 const actionRow=container.components.find(component=>component.type===1);
 if(!voteDisplay||!actionRow)throw new Error('SSU vote display or buttons missing');
 voteDisplay.content='<:pin:1580755170319671387> **Votes Required:** 12\n<:sparkle:1580755132768067674> **Votes:** '+record.voters.length;
 const voteButton=actionRow.components.find(component=>component.custom_id&&component.custom_id.startsWith('ssuvote_vote:'));
 if(voteButton)voteButton.label='VOTE ('+record.voters.length+')';
 await message.edit({components});
}
const PREFIX='?',DEFAULT_REASON='No reason provided';
const cmds=['ban','softban','kick','warn','timeout'].map(name=>{const c=new SlashCommandBuilder().setName(name).setDescription({ban:'Ban a member',softban:'Ban/unban to clear recent messages',kick:'Kick a member',warn:'Warn a member',timeout:'Timeout a member'}[name]).addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true));if(name==='timeout')c.addStringOption(o=>o.setName('duration').setDescription('e.g. 10m, 2h, 1d').setRequired(true));c.addStringOption(o=>o.setName('reason').setDescription('Reason'));return c.toJSON();});
cmds.push(new SlashCommandBuilder().setName('commands').setDescription('Show commands').toJSON());
cmds.push(new SlashCommandBuilder().setName('emojiadd').setDescription('Add all of Crusader’s emojis to this server').toJSON());
cmds.push(new SlashCommandBuilder().setName('emojilist').setDescription('List emojis Crusader can access').toJSON());
cmds.push(new SlashCommandBuilder().setName('promote').setDescription('Promote a member and announce it').addUserOption(o=>o.setName('user').setDescription('Member being promoted').setRequired(true)).addRoleOption(o=>o.setName('new_rank').setDescription('New rank role').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason for the promotion').setRequired(true)).addStringOption(o=>o.setName('notes').setDescription('Optional additional notes')).toJSON());
cmds.push(new SlashCommandBuilder().setName('infract').setDescription('Issue a staff infraction').addUserOption(o=>o.setName('user').setDescription('Staff member being infracted').setRequired(true)).addStringOption(o=>o.setName('type').setDescription('Infraction type').setRequired(true).addChoices({name:'Strike',value:'strike'},{name:'Warning',value:'warning'},{name:'Under investigation',value:'investigation'},{name:'Termination',value:'termination'},{name:'Blacklist',value:'blacklist'},{name:'Retirement',value:'retirement'})).addStringOption(o=>o.setName('reason').setDescription('Reason for the infraction').setRequired(true)).addStringOption(o=>o.setName('notes').setDescription('Optional additional notes')).toJSON());
cmds.push(new SlashCommandBuilder().setName('ssuvote').setDescription('Start an SSU session vote').toJSON());
cmds.push(new SlashCommandBuilder().setName('ssustart').setDescription('Announce that an SSU session has started').toJSON());
cmds.push(new SlashCommandBuilder().setName('ssd').setDescription('Announce a session shutdown').toJSON());
cmds.push(new SlashCommandBuilder().setName('caselogs').setDescription('View a staff member’s previous promotions and infractions').addUserOption(o=>o.setName('user').setDescription('Staff member to look up').setRequired(true)).toJSON());
cmds.push(new SlashCommandBuilder().setName('staff').setDescription('Staff-related commands').addSubcommand(sub=>sub.setName('feedback').setDescription('Submit feedback for a staff member').addUserOption(o=>o.setName('member').setDescription('Staff member receiving feedback').setRequired(true)).addIntegerOption(o=>o.setName('rating').setDescription('Rating from 1 to 5 stars').setRequired(true).setMinValue(1).setMaxValue(5)).addStringOption(o=>o.setName('notes').setDescription('Feedback notes').setRequired(false))).toJSON());
const help='**Crusader commands**\n?ban @user [reason]\n?softban @user [reason]\n?kick @user [reason]\n?warn @user [reason]\n?timeout @user 10m [reason]\n?emojiadd (Ownership only)\n?emojilist\n?commands\nSlash commands also work.';
function parseDur(s){const re=/(\d+)([smhdw])/gi;let total=0,m,used='';while((m=re.exec(s))){total+=+m[1]*({s:1000,m:60000,h:3600000,d:86400000,w:604800000}[m[2].toLowerCase()]);used+=m[0];}return total&&used.toLowerCase()===s.toLowerCase()&&total<=28*86400000?total:null;}
function durText(ms){if(ms%86400000===0)return ms/86400000+'d';if(ms%3600000===0)return ms/3600000+'h';if(ms%60000===0)return ms/60000+'m';return ms/1000+'s';}
async function run(guild,mod,user,action,reason,duration){if(!canRunCommand(mod,action))return 'You don’t have access to that command.';const member=await guild.members.fetch(user.id).catch(()=>null);if(!member)return 'Member not found.';if(user.id===mod.id)return 'You can’t moderate yourself.';if(user.id===guild.ownerId)return 'Can’t moderate the server owner.';
const perm=action==='ban'||action==='softban'?PermissionFlagsBits.BanMembers:action==='kick'?PermissionFlagsBits.KickMembers:PermissionFlagsBits.ModerateMembers;
if(mod.id!==guild.ownerId&&mod.roles.highest.comparePositionTo(member.roles.highest)<=0)return 'Your role is too low.';
if(!guild.members.me.permissions.has(perm))return 'I need permission.';if(guild.members.me.roles.highest.comparePositionTo(member.roles.highest)<=0)return 'My role is too low.';
try{if(action==='ban')await member.ban({reason});else if(action==='softban'){await member.ban({reason,deleteMessageSeconds:86400});await guild.members.unban(user.id,reason);}else if(action==='kick')await member.kick(reason);else if(action==='warn')db.prepare('INSERT INTO warnings(guild_id,user_id,moderator_id,reason,created_at) VALUES(?,?,?,?,?)').run(guild.id,user.id,mod.id,reason,new Date().toISOString());else await member.timeout(duration,reason);
return ({ban:'Banned',softban:'Softbanned',kick:'Kicked',warn:'Warned',timeout:'Timed out'}[action])+' '+user.tag+(action==='timeout'?' for '+durText(duration):'')+'.';}catch(e){console.error(e);return 'Action failed.';}}
// Welcome message and automatic member role.
const WELCOME_CHANNEL_ID='1579091400841240747';
const MEMBER_ROLE_ID='1579131113341714581';
client.on('guildMemberAdd',async member=>{
 try{
  const role=await member.guild.roles.fetch(MEMBER_ROLE_ID);
  if(role)await member.roles.add(role,'Automatic member role on join');
  else console.error('Welcome role not found: '+MEMBER_ROLE_ID);
 }catch(e){console.error('Could not assign welcome role to '+member.user.tag,e);}
 try{
  const channel=await member.guild.channels.fetch(WELCOME_CHANNEL_ID);
  if(!channel||!channel.isTextBased()||!channel.send)throw new Error('Welcome channel not found or is not a text channel.');
  const section=new SectionBuilder()
   .addTextDisplayComponents(new TextDisplayBuilder().setContent('<:bell:1580755173557403809> Hello <@'+member.id+'>! Welcome to <:nycrp:1580753247864623187> **New York City Roleplay.** Check out the channels below. We hope you enjoy your stay.'))
   .setButtonAccessory(new ButtonBuilder().setCustomId('crusader_welcome_sparkle').setEmoji({id:'1580755132768067674',name:'sparkle'}).setStyle(ButtonStyle.Secondary).setDisabled(true));
  const links=new ActionRowBuilder().addComponents(
   new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Information').setEmoji({id:'1580755129563619460',name:'book'}).setURL('https://discord.com/channels/1578491020092641320/1578537565454336070'),
   new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Assistance ').setEmoji({id:'1580755139558514870',name:'ticket'}).setURL('https://discord.com/channels/1578491020092641320/1578537591723131000')
  );
  await channel.send({flags:MessageFlags.IsComponentsV2,components:[section,links]});
 }catch(e){console.error('Could not send welcome message for '+member.user.tag,e);}
});
client.once('ready',async()=>{console.log('Crusader online: '+client.user.tag);for(const guild of client.guilds.cache.values()){try{await guild.commands.set(cmds);console.log('Synced '+cmds.length+' slash commands to '+guild.name);}catch(e){console.error('Command sync error in '+guild.name,e);}}});
client.on('interactionCreate',async i=>{
if(i.isButton()&&i.guild){
 const [kind,messageId]=i.customId.split(':');
 if((kind==='ssuvote_vote'||kind==='ssuvote_view')&&messageId){
  const record=ssuVotes[messageId];
  if(!record||record.guildId!==i.guild.id)return i.reply({content:'This SSU vote is no longer available.',ephemeral:true});
  if(kind==='ssuvote_vote'){
   if(record.voters.includes(i.user.id))return i.reply({content:'You have already voted for this session.',ephemeral:true});
   await i.deferReply({ephemeral:true});
   record.voters.push(i.user.id);saveSsuVotes();
   try{await refreshSsuVoteMessage(record);}catch(e){console.error('Could not refresh SSU vote count:',e);}
   return i.editReply('Your vote has been recorded. You are required to join if the session starts.');
  }
  const mentions=record.voters.length?record.voters.map(id=>'<@'+id+'>').join('\n'):'No one has voted yet.';
  return i.reply({content:'**SSU Voters ('+record.voters.length+')**\n'+mentions,allowedMentions:{users:record.voters},ephemeral:true});
 }
}
if(!i.isChatInputCommand()||!i.guild)return;
const mod=await i.guild.members.fetch(i.user.id).catch(()=>null);
if(!mod)return i.reply({content:'Could not verify your server roles.',ephemeral:true});
if(i.commandName==='caselogs'){
 if(!canRunCommand(mod,'caselogs'))return i.reply({content:'You don’t have access to that command.',ephemeral:true});
 const user=i.options.getUser('user');
 await i.deferReply({ephemeral:true});
 const sources=[
  {kind:'Promotion',id:'1578552112894185673'},
  {kind:'Infraction',id:INFRACTION_CHANNEL_ID}
 ];
 const extractText=(value)=>{
  if(!value)return '';
  if(Array.isArray(value))return value.map(extractText).filter(Boolean).join('\n');
  if(typeof value==='string')return '';
  if(typeof value!=='object')return '';
  let out=typeof value.content==='string'?value.content:'';
  for(const key of ['components','accessory','embeds','fields'])if(value[key])out+='\n'+extractText(value[key]);
  if(typeof value.description==='string')out+='\n'+value.description;
  if(typeof value.title==='string')out+='\n'+value.title;
  if(typeof value.name==='string'&&typeof value.value==='string')out+='\n'+value.name+': '+value.value;
  return out;
 };
 const records=[];
 try{
  for(const source of sources){
   const channel=await client.channels.fetch(source.id).catch(()=>null);
   if(!channel||!channel.isTextBased()||!channel.messages||channel.guildId!==i.guild.id){
    console.warn('Case log channel unavailable or belongs to another server: '+source.id);
    continue;
   }
   let before;
   while(true){
    const batch=await channel.messages.fetch({limit:100,...(before?{before}:{})});
    if(!batch.size)break;
    for(const message of batch.values()){
     if(!message.components||!message.components.length)continue;
     const raw=message.components.map(component=>component.toJSON?component.toJSON():component);
     const body=extractText(raw);
     if(body.includes('<@'+user.id+'>')||body.includes('<@!'+user.id+'>')){
      records.push({kind:source.kind,createdAt:message.createdAt,body});
     }
    }
    before=batch.last().id;
    if(batch.size<100)break;
   }
  }
  records.sort((a,b)=>a.createdAt-b.createdAt);
  if(!records.length)return i.editReply('No previous promotions or infractions were found for '+user.tag+'.');
  const lines=records.map((record,index)=>{
   const clean=record.body.replace(/\n{3,}/g,'\n\n').trim();
   return '**'+(index+1)+'. '+record.kind+' — '+record.createdAt.toLocaleString()+'**\n'+clean;
  });
  const chunks=[];
  let current='**Case logs for '+user.tag+'** — '+records.length+' record(s)\n\n';
  for(const line of lines){
   const addition=line+'\n\n';
   if((current+addition).length>1850&&current.trim()){
    chunks.push(current.trim());
    current='**Case logs continued for '+user.tag+'**\n\n';
   }
   current+=addition;
  }
  if(current.trim())chunks.push(current.trim());
  await i.editReply({content:chunks[0],allowedMentions:{parse:[]}});
  for(const chunk of chunks.slice(1))await i.followUp({content:chunk,ephemeral:true,allowedMentions:{parse:[]}});
 }catch(e){
  console.error('Case logs lookup failed:',e);
  if(i.replied||i.deferred)return i.editReply('Could not retrieve the case logs. Check that I can view the promotion and infraction channels, then check the bot logs.');
  return i.reply({content:'Could not retrieve the case logs. Check the bot logs.',ephemeral:true});
 }
 return;
}
if(i.commandName==='staff'&&i.options.getSubcommand()==='feedback'){
 const staffUser=i.options.getUser('member');
 const rating=i.options.getInteger('rating');
 const notes=i.options.getString('notes')||'None';
 const recipient=await i.guild.members.fetch(staffUser.id).catch(()=>null);
 if(!recipient)return i.reply({content:'That member could not be found in this server.',ephemeral:true});
 if(!recipient.roles.cache.has('1579105161027133501'))return i.reply({content:'Feedback can only be submitted for members with the designated staff role.',ephemeral:true});
 const feedbackChannel=await i.guild.channels.fetch('1578548814044864673').catch(()=>null);
 if(!feedbackChannel||!feedbackChannel.isTextBased()||!feedbackChannel.guildId||feedbackChannel.guildId!==i.guildId)return i.reply({content:'The staff feedback channel could not be found in this server or is not a text channel.',ephemeral:true});
 const stars='<:star:1580755147955634216>'.repeat(rating);
 const components=[{
  type:17,
  components:[
   {type:12,items:[{media:{url:'https://cdn.discordapp.com/attachments/1579163037196091433/1580722669450690630/PLACEHOLDER_6.png?ex=6b1dd3b4&is=6b1c8234&hm=fbb674b1cce220d4e9eb7e3bea7a28802c0f660d7fb209437253ff6d25acac2b&'}}]},
   {type:14,spacing:2},
   {type:10,content:'<:sword:1580755126900097034> **Staff Member:** <@'+staffUser.id+'>\n\n<:sparkle:1580755132768067674> **Rating:** '+stars+'\n\n<:book:1580755129563619460> **Notes:** '+notes},
   {type:14,spacing:2},
   {type:12,items:[{media:{url:'https://cdn.discordapp.com/attachments/1579163037196091433/1580722890935115906/S_20.png?ex=6b1dd3e9&is=6b1c8269&hm=a59a294a9f3605f77aa247870ac984373184196e2c2b2e5bda070a07bcd0acda&'}}]}
  ]
 }];
 try{
  await feedbackChannel.send({content:'<@'+staffUser.id+'>',allowedMentions:{users:[staffUser.id]}});
  await feedbackChannel.send({flags:MessageFlags.IsComponentsV2,components,allowedMentions:{parse:[]}});
  return i.reply({content:'Staff feedback submitted successfully.',ephemeral:true});
 }catch(e){
  console.error('Staff feedback submission failed:',e);
  return i.reply({content:'Could not submit staff feedback. Check the bot logs.',ephemeral:true}).catch(()=>{});
 }
}
if(i.commandName==='ssd'){
 if(!canRunCommand(mod,'ssd'))return i.reply({content:'You don’t have access to that command.',ephemeral:true});
 const components=[{
  type:17,
  components:[
   {type:12,items:[{media:{url:'https://cdn.discordapp.com/attachments/1579163037196091433/1580722677864341635/PLACEHOLDER_3.png?ex=6b1d2af6&is=6b1bd976&hm=c4af57b954530b204628141bd2d2c1965273c5882707376b6667c492de4d0996&'}}]},
   {type:14,spacing:2},
   {type:10,content:'## <:hammer:1580755115781132288> Session Shut Down <:game:1580755091194126336> '},
   {type:10,content:'> The directive team has decided to initiate a **SSD**. Please don’t join the game at this time, as you will face punishment for joining. Stay tuned for the next SSU!'},
   {type:14,spacing:2},
   {type:12,items:[{media:{url:'https://cdn.discordapp.com/attachments/1579163037196091433/1580722890935115906/S_20.png?ex=6b1d2b29&is=6b1bd9a9&hm=58d9cf04c2d721f8bbcdfd4681857e735ba57d6eb0ee2ee236625cced0a8224a&'}}]}
  ]
 }];
 try{
  await i.channel.send({flags:MessageFlags.IsComponentsV2,components});
  return i.reply({content:'Session shutdown announcement posted.',ephemeral:true});
 }catch(e){
  console.error('SSD announcement failed:',e);
  return i.reply({content:'Could not post the SSD announcement. Check the bot logs.',ephemeral:true}).catch(()=>{});
 }
}
if(i.commandName==='ssustart'){
 if(!canRunCommand(mod,'ssustart'))return i.reply({content:'You don’t have access to that command.',ephemeral:true});
 const buildSsuStartComponents=(minutes)=>[{
  type:17,
  components:[
   {type:12,items:[{media:{url:'https://cdn.discordapp.com/attachments/1579163037196091433/1580722677864341635/PLACEHOLDER_3.png?ex=6b1d2af6&is=6b1bd976&hm=c4af57b954530b204628141bd2d2c1965273c5882707376b6667c492de4d0996&'}}]},
   {type:14,spacing:2},
   {type:10,content:'## <:game:1580755091194126336> Session Start Up <:game:1580755091194126336>'},
   {type:9,components:[{type:10,content:'We’ve reached the required amount of votes, and the directive team has initiated a session! Join the game with the info below and have a fun RP! <:nycrp:1580753247864623187>'}],accessory:{type:2,style:5,label:'Server Link',emoji:{id:'1580755091194126336',name:'game',animated:false},url:'https://discohook.app/',disabled:true}},
   {type:14,spacing:2},
   {type:10,content:'\`Online Players: 0\`\n\n\`Server Owner: null\`\n\n\`In Queue: 0\`'},
   {type:14,spacing:2},
   {type:10,content:'<:announce:1580755094339584171> *Session up for '+minutes+' minutes*'}
  ]
 }];
 try{
  await i.channel.send({content:'@here <@&1579170843039236127>',allowedMentions:{parse:['everyone'],roles:['1579170843039236127']}});
  const message=await i.channel.send({flags:MessageFlags.IsComponentsV2,components:buildSsuStartComponents(0)});
  await i.reply({content:'SSU start announcement posted. ERLC information is currently set to 0/null; no ERLC data is being fetched.',ephemeral:true});
  const startedAt=Date.now();
  const timer=setInterval(async()=>{
   const minutes=Math.floor((Date.now()-startedAt)/60000);
   try{await message.edit({components:buildSsuStartComponents(minutes)});}
   catch(e){console.error('Could not update SSU session duration:',e);clearInterval(timer);}
  },60000);
 }catch(e){console.error('SSU start announcement failed:',e);return i.reply({content:'Could not post the SSU start announcement. Check the bot logs.',ephemeral:true}).catch(()=>{});}
 return;
}
if(i.commandName==='ssuvote'){
 if(!canRunCommand(mod,'ssuvote'))return i.reply({content:'You don’t have access to that command.',ephemeral:true});
 const voteId=Date.now().toString(36)+Math.random().toString(36).slice(2,8);
 const cardComponents=[
  {type:14},
  {type:17,components:[
   {type:12,items:[{media:{url:'https://cdn.discordapp.com/attachments/1579163037196091433/1580722677864341635/PLACEHOLDER_3.png?ex=6b1d2af6&is=6b1bd976&hm=c4af57b954530b204628141bd2d2c1965273c5882707376b6667c492de4d0996&'}}]},
   {type:14,spacing:2},
   {type:10,content:'## <:game:1580755091194126336>  Session Startup Vote <:game:1580755091194126336>  \n'},
   {type:10,content:'The directive team has decided to initiate a **session vote**! If you are able to get on the server, vote for it to start. If we reach the required amount, we’ll start.'},
   {type:14,divider:false,spacing:1},
   {type:10,content:'*Remember, if you vote you are **required** to join or face punishment*'},
   {type:14,spacing:1},
   {type:10,content:'<:pin:1580755170319671387> **Votes Required:** 12\n<:sparkle:1580755132768067674> **Votes:** 0'},
   {type:14,spacing:1},
   {type:1,components:[
    {type:2,style:2,label:'VOTE (0)',emoji:{id:'1580755147955634216',name:'star'},custom_id:'ssuvote_vote:'+voteId},
    {type:2,style:2,label:'View Voters',emoji:{id:'1580755129563619460',name:'book'},custom_id:'ssuvote_view:'+voteId}
   ]}
  ]}
 ];
 try{
  await i.channel.send({content:'@here <@&1579170843039236127>',allowedMentions:{parse:['everyone'],roles:['1579170843039236127']}});
  const message=await i.channel.send({flags:MessageFlags.IsComponentsV2,components:cardComponents});
  ssuVotes[voteId]={guildId:i.guild.id,channelId:i.channel.id,messageId:message.id,voters:[]};
  saveSsuVotes();
  return i.reply({content:'SSU vote posted successfully.',ephemeral:true});
 }catch(e){console.error('SSU vote creation failed:',e);return i.reply({content:'Could not create the SSU vote. Check the bot logs.',ephemeral:true});}
}
if(i.commandName==='commands')return i.reply({content:help,ephemeral:true});
if(i.commandName==='infract'){
 if(!canRunCommand(mod,'infract'))return i.reply({content:'You don’t have access to that command.',ephemeral:true});
 await i.deferReply({ephemeral:true});
 const user=i.options.getUser('user');
 const type=i.options.getString('type');
 const reason=i.options.getString('reason');
 const notes=i.options.getString('notes')||'None';
 if(user.id===i.user.id)return i.editReply('You cannot infract yourself.');
 const target=await i.guild.members.fetch(user.id).catch(()=>null);
 if(!target)return i.editReply('Member not found in this server.');
 const actorRank=STAFF_RANK_ORDER.findIndex(id=>mod.roles.cache.has(id));
 const targetRank=STAFF_RANK_ORDER.findIndex(id=>target.roles.cache.has(id));
 if(targetRank===-1)return i.editReply('That member does not have a recognized GFRP staff rank.');
 if(actorRank===-1||actorRank>=targetRank)return i.editReply('You can only issue infractions to staff members below your rank.');
 const botMember=await i.guild.members.fetchMe();
 if(!botMember.permissions.has(PermissionFlagsBits.ManageRoles))return i.editReply('I need Manage Roles permission to issue infractions.');
 const allInfractionRoles=[...INFRACTION_ROLES.strike,...INFRACTION_ROLES.warning,INFRACTION_ROLES.investigation];
 const roleObjects=await Promise.all(allInfractionRoles.map(id=>i.guild.roles.fetch(id).catch(()=>null)));
 if(roleObjects.some(role=>!role))return i.editReply('One or more configured infraction roles could not be found in this server.');
 const roleById=new Map(roleObjects.map(role=>[role.id,role]));
 if(allInfractionRoles.some(id=>botMember.roles.highest.comparePositionTo(roleById.get(id))<=0))return i.editReply('My highest role must be above every infraction role.');
 const channel=await client.channels.fetch(INFRACTION_CHANNEL_ID).catch(()=>null);
 if(!channel||!channel.isTextBased()||!channel.send||channel.guildId!==i.guild.id)return i.editReply('The infraction channel could not be found in this server.');
 const warningIds=INFRACTION_ROLES.warning;
 const strikeIds=INFRACTION_ROLES.strike;
 const currentWarning=warningIds.findIndex(id=>target.roles.cache.has(id));
 const currentStrike=strikeIds.findIndex(id=>target.roles.cache.has(id));
 let punishment='';
 let convertedWarning=false;
 let thirdStrike=false;
 try{
  if(type==='termination'||type==='blacklist'||type==='retirement'){
   punishment=type==='termination'?'Termination':type==='blacklist'?'Blacklist':'Retirement';
  }else if(type==='investigation'){
   if(!target.roles.cache.has(INFRACTION_ROLES.investigation))await target.roles.add(roleById.get(INFRACTION_ROLES.investigation),'Placed under investigation by '+i.user.tag+': '+reason);
   punishment='Under Investigation';
  }else{
   const isWarning=type==='warning';
   if(isWarning&&currentWarning>=1){
    if(currentWarning===1)await target.roles.add(roleById.get(warningIds[2]),'Third warning issued before conversion to a strike');
    await target.roles.remove(warningIds.map(id=>roleById.get(id)).filter(role=>target.roles.cache.has(role.id)||id===warningIds[2]),'Three warnings converted into a strike');
    convertedWarning=true;
   }else if(isWarning){
    const next=currentWarning<0?0:currentWarning+1;
    if(currentWarning>=0)await target.roles.remove(roleById.get(warningIds[currentWarning]),'Warning progression');
    await target.roles.add(roleById.get(warningIds[next]),'Warning issued by '+i.user.tag+': '+reason);
    punishment='Warning '+(next+1);
   }
   if(!isWarning||convertedWarning){
    const nextStrike=currentStrike<0?0:currentStrike+1;
    if(currentStrike>=0&&currentStrike<2)await target.roles.remove(roleById.get(strikeIds[currentStrike]),'Strike progression');
    if(nextStrike>=2){
     if(currentStrike!==2)await target.roles.add(roleById.get(strikeIds[2]),'Third strike issued by '+i.user.tag+': '+reason);
     thirdStrike=true;
     punishment='Strike 3';
    }else{
     await target.roles.add(roleById.get(strikeIds[nextStrike]),(convertedWarning?'Third warning converted to strike':'Strike issued by '+i.user.tag)+': '+reason);
     punishment='Strike '+(nextStrike+1);
    }
   }
  }
  const card=new ContainerBuilder()
   .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('https://cdn.discordapp.com/attachments/1579163037196091433/1580722672315400314/PLACEHOLDER_5.png?ex=6b1c8235&is=6b1b30b5&hm=fb21a0870aaa91de105ff419f0db3a21df88ffe99f006b5a4f7421e9a9b2bb49&')))
   .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))
   .addTextDisplayComponents(new TextDisplayBuilder().setContent('## <:book:1580755129563619460> NYCRP - Infraction <:hammer:1580755115781132288>'))
   .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(false))
   .addTextDisplayComponents(new TextDisplayBuilder().setContent('> *Hello. Sadly, the HR team has decided to issue you an infraction. This is because you committed misconduct. We need to issue discipline to make sure the server is fair, fun, and equal. Please refrain from arguing about your infraction.*'))
   .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))
   .addTextDisplayComponents(new TextDisplayBuilder().setContent('**User:** <@'+user.id+'>\n\n**Punishment:** '+punishment+'\n\n**Reason:** '+reason+'\n\n**Notes:** '+notes))
   .addTextDisplayComponents(new TextDisplayBuilder().setContent('*Signed, '+mod.displayName+'*'))
   .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))
   .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('https://cdn.discordapp.com/attachments/1579163037196091433/1580722890935115906/S_20.png?ex=6b1d2b29&is=6b1bd9a9&hm=58d9cf04c2d721f8bbcdfd4681857e735ba57d6eb0ee2ee236625cced0a8224a&')));
  await channel.send('<@'+user.id+'>');
  const announcement={flags:MessageFlags.IsComponentsV2,components:[card]};
  const announcementMessage=await channel.send(announcement);
  await announcementMessage.startThread({name:'information'});
  let dmSent=true;
  try{await target.send(announcement);}catch(dmError){dmSent=false;console.error('Could not DM infraction to '+user.tag,dmError);}
  if(thirdStrike)await channel.send('<@'+user.id+'> You have reached three strikes, and you have 24 hours to appeal any of them or face termination from the staff team.');
  return i.editReply('Issued '+punishment+' to '+user.tag+(convertedWarning?' (three warnings cleared and converted into a strike).':'')+(thirdStrike?' The 24-hour appeal notice was sent.':'')+(dmSent?' A copy was sent by DM.':' Could not DM the user; their privacy settings may block messages.'));
 }catch(e){console.error('Infraction command failed:',e);return i.editReply('The infraction could not be completed. Check the bot logs.');}
}
if(i.commandName==='promote'){
 if(!canRunCommand(mod,'promote'))return i.reply({content:'You don’t have access to that command.',ephemeral:true});
 await i.deferReply({ephemeral:true});
 const user=i.options.getUser('user');
 const selectedRole=i.options.getRole('new_rank');
 const reason=i.options.getString('reason');
 const notes=i.options.getString('notes')||'None';
 if(user.id===i.user.id)return i.editReply('You cannot promote yourself.');
 const target=await i.guild.members.fetch(user.id).catch(()=>null);
 if(!target)return i.editReply('Member not found in this server.');
 const role=await i.guild.roles.fetch(selectedRole.id).catch(()=>null);
 if(!role)return i.editReply('The selected role could not be found.');
 if(role.managed||role.id===i.guild.id)return i.editReply('That role cannot be assigned by the bot.');
 const botMember=await i.guild.members.fetchMe();
 if(!botMember.permissions.has(PermissionFlagsBits.ManageRoles))return i.editReply('I need Manage Roles permission to assign promotions.');
 if(botMember.roles.highest.comparePositionTo(role)<=0)return i.editReply('My highest role must be above the selected rank role.');
 if(i.user.id!==i.guild.ownerId&&mod.roles.highest.comparePositionTo(role)<=0)return i.editReply('Your highest role must be above the selected rank role.');
 const channel=await client.channels.fetch('1578552112894185673').catch(()=>null);
 if(!channel||!channel.isTextBased()||!channel.send)return i.editReply('The promotion announcement channel could not be found.');
 if(channel.guildId!==i.guild.id)return i.editReply('Run this command in the server that owns the promotion announcement channel.');
 try{
  await target.roles.add(role,'Promotion issued by '+i.user.tag+': '+reason);
  const card=new ContainerBuilder()
   .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('https://cdn.discordapp.com/attachments/1579163037196091433/1580722674118697091/PLACEHOLDER_4.png?ex=6b1c8235&is=6b1b30b5&hm=7191ab6a0f7ff687679773f8c0b39473600091b45f85c09387a53a743854bb56&')))
   .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))
   .addTextDisplayComponents(new TextDisplayBuilder().setContent('## <:sparkle:1580755132768067674> NYCRP - Promotion <:sparkle:1580755132768067674>'))
   .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(false))
   .addTextDisplayComponents(new TextDisplayBuilder().setContent('> *Congratulations! The HR team has decided to issue you a promotion. We found this rank fit for you, so you’re rank was increased. If you have any issue, make a ticket.*'))
   .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))
   .addTextDisplayComponents(new TextDisplayBuilder().setContent('**User:** <@'+user.id+'>\n\n**New Rank:** <@&'+role.id+'>\n\n**Reason:** '+reason+'\n\n**Notes:** '+notes))
   .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large))
   .addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('https://cdn.discordapp.com/attachments/1579163037196091433/1580722890935115906/S_20.png?ex=6b1d2b29&is=6b1bd9a9&hm=58d9cf04c2d721f8bbcdfd4681857e735ba57d6eb0ee2ee236625cced0a8224a&')));
  await channel.send('<@'+user.id+'>');
  const announcement={flags:MessageFlags.IsComponentsV2,components:[card]};
  await channel.send(announcement);
  let dmSent=true;
  try{await target.send(announcement);}catch(dmError){dmSent=false;console.error('Could not DM promotion to '+user.tag,dmError);}
  return i.editReply('Promoted '+user.tag+' to '+role.name+' and posted the announcement.'+(dmSent?' A copy was sent by DM.':' Could not DM the user; their privacy settings may block messages.'));
 }catch(e){console.error('Promotion command failed:',e);return i.editReply('The promotion could not be completed. Check the bot logs.');}
}

if(i.commandName==='emojilist'){
if(!canRunCommand(mod,'emojilist'))return i.reply({content:'You don’t have access to that command.',ephemeral:true});
const pool=await getApplicationEmojiPool();
if(!pool.length)return i.reply({content:'No saved application emojis found for Crusader.',ephemeral:true});
const lines=pool.map(e=>e.toString()+' `'+e.name+'`');
let chunk='';
for(const line of lines){if((chunk+'\n'+line).length>1900){if(!chunk){chunk=line;continue;}if(!i.replied)await i.reply({content:chunk,ephemeral:true});else await i.followUp({content:chunk,ephemeral:true});chunk='';}chunk+=(chunk?'\n':'')+line;}
if(chunk){if(!i.replied)await i.reply({content:chunk,ephemeral:true});else await i.followUp({content:chunk,ephemeral:true});}
return;
}
if(i.commandName==='emojiadd'){
if(!canRunCommand(mod,'emojiadd'))return i.reply({content:'Only the Ownership Team can use this command.',ephemeral:true});
const botMember=await i.guild.members.fetchMe();
if(!botMember.permissions.has(PermissionFlagsBits.ManageGuildExpressions))return i.reply({content:'I need Manage Expressions permission in this server.',ephemeral:true});
await i.deferReply({ephemeral:true});
const pool=await getApplicationEmojiPool();
if(!pool.length)return i.editReply('No saved application emojis found for Crusader.');
const targetEmojis=await i.guild.emojis.fetch();
const existing=new Set(targetEmojis.map(e=>e.name));
let added=0,skipped=0;
for(const emoji of pool){if(existing.has(emoji.name)){skipped++;continue;}try{await i.guild.emojis.create({attachment:emoji.imageURL(),name:emoji.name,reason:'Added with Crusader /emojiadd'});existing.add(emoji.name);added++;}catch(e){skipped++;console.error('Could not add emoji '+emoji.name,e.message);}}
return i.editReply('Added '+added+' emojis. Skipped '+skipped+'.');
}
const u=i.options.getUser('user'),r=i.options.getString('reason')||DEFAULT_REASON;let d;
if(i.commandName==='timeout'){d=parseDur(i.options.getString('duration'));if(!d)return i.reply({content:'Invalid duration (max 28 days).',ephemeral:true});}
const reply=await run(i.guild,mod,u,i.commandName,r,d);
return i.reply({content:reply,ephemeral:true});
});
client.on('messageCreate',async m=>{
if(m.author.bot||!m.guild||!m.content.startsWith(PREFIX))return;
const a=m.content.slice(1).trim().split(/\s+/),c=(a.shift()||'').toLowerCase();
if(c==='commands'||c==='help')return m.reply(help);
if(c==='emojilist'){
try{
if(!canRunCommand(m.member,'emojilist'))return m.reply('You don’t have access to that command.');
const pool=await getApplicationEmojiPool();
if(!pool.length)return m.reply("I couldn't find any saved application emojis for Crusader.");
const lines=pool.map(e=>e.toString()+' `'+e.name+'`');
let chunk='';
for(const line of lines){if((chunk+'\n'+line).length>1900&&chunk){await m.reply(chunk);chunk='';}chunk+=(chunk?'\n':'')+line;}
if(chunk)await m.reply(chunk);
}catch(e){console.error('Prefix emojilist failed:',e);await m.reply('I couldn’t load the emoji list. Check the bot logs.').catch(()=>{});}
return;
}
if(c==='emojiadd'){
try{
if(!canRunCommand(m.member,'emojiadd'))return m.reply('Only the Ownership Team can use this command.');
const botMember=await m.guild.members.fetchMe();
if(!botMember.permissions.has(PermissionFlagsBits.ManageGuildExpressions))return m.reply('I need Manage Expressions permission in this server.');
const pool=await getApplicationEmojiPool();
if(!pool.length)return m.reply("I couldn't find any saved application emojis for Crusader.");
const targetEmojis=await m.guild.emojis.fetch();
const existing=new Set(targetEmojis.map(e=>e.name));
let added=0,skipped=0;
for(const emoji of pool){
if(existing.has(emoji.name)){skipped++;continue;}
try{await m.guild.emojis.create({attachment:emoji.imageURL(),name:emoji.name,reason:'Added with Crusader ?emojiadd'});existing.add(emoji.name);added++;}
catch(e){skipped++;console.error('Could not add emoji '+emoji.name,e.message);}
}
return m.reply('Added '+added+' emojis. Skipped '+skipped+'.');
}catch(e){console.error('Prefix emojiadd failed:',e);return m.reply('Emoji import failed. Check the bot logs.').catch(()=>{});}
}
if(!['ban','softban','kick','warn','timeout'].includes(c))return;
const u=m.mentions.users.first();
if(!u)return m.reply('Mention a member.');
let d;
if(c==='timeout'){d=parseDur(a[0]||'');if(!d)return m.reply('Invalid duration (max 28 days).');a.shift();}
return m.reply(await run(m.guild,m.member,u,c,a.join(' ')||DEFAULT_REASON,d));
});
client.login(process.env.DISCORD_TOKEN);
