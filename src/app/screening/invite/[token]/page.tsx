import ScreeningInvite from './screening-invite'
export default async function Page({params}:{params:Promise<{token:string}>}){const {token}=await params;return <ScreeningInvite token={token}/>}
