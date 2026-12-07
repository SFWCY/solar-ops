import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Language } from "@/types/ops";
import { rawDictionary } from "@/i18n/raw-dictionary";
import { thailand } from "@/data/seed";

export const locales: Record<Language, { label: string; document: string; title: string }> = {
  "zh-CN": { label: "简体中文", document: "prd.md", title: "日巡 · 光伏运维管理系统" },
  en: { label: "English", document: "prd.en.md", title: "Rixun · Solar Field Operations" },
  th: { label: "ไทย", document: "prd.th.md", title: "Rixun · ระบบปฏิบัติการโซลาร์" },
};

const extraDictionary = `
# Account roles and surveys
高级管理员|Senior administrator|ผู้ดูแลระบบระดับสูง
普通管理员（只读）|Administrator (read-only)|ผู้ดูแลระบบ (อ่านอย่างเดียว)
现场账号|Field accounts|บัญชีภาคสนาม
安装队员|Installation team member|สมาชิกทีมติดตั้ง
外勤勘查员|Field surveyor|เจ้าหน้าที่สำรวจภาคสนาม
查看和编辑全部业务数据，管理账号与权限。|View and edit all business records, and manage accounts and permissions.|ดูและแก้ไขข้อมูลทั้งหมด พร้อมจัดการบัญชีและสิทธิ์
查看全部业务数据和报表，可导出，不可修改业务数据。|View and export all business records and reports with read-only access.|ดูและส่งออกข้อมูลและรายงานทั้งหมดด้วยสิทธิ์อ่านอย่างเดียว
查看并更新本安装队的施工记录，处理本人负责的运维工单。|View and update your team's construction records and work on tickets assigned to you.|ดูและอัปเดตงานก่อสร้างของทีมตนเอง และดำเนินการใบงานที่ได้รับมอบหมาย
录入和查看本人负责的勘查，可编辑尚未开工的勘查，其中包括证件和房屋照片。|Log and view surveys assigned to you. Edit survey documents and household photos before construction starts.|บันทึกและดูงานสำรวจที่ได้รับมอบหมาย แก้ไขเอกสารและรูปบ้านได้ก่อนเริ่มก่อสร้าง
我的账号|My account|บัญชีของฉัน
我的勘查|My surveys|งานสำรวจของฉัน
查看和补充指派给你的住户勘查资料。|Review and complete the household surveys assigned to you.|ตรวจสอบและกรอกข้อมูลงานสำรวจครัวเรือนที่ได้รับมอบหมาย
搜索住户或站点|Search households or sites|ค้นหาครัวเรือนหรือไซต์
暂无匹配的勘查记录|No matching surveys|ไม่พบงานสำรวจที่ตรงกัน
勘查记录未找到|Survey not found|ไม่พบงานสำรวจ
仅下发勘查任务|Assign survey only|มอบหมายงานสำรวจเท่านั้น
下发勘查|Assign survey|มอบหมายงานสำรวจ
勘查负责人|Assigned surveyor|ผู้รับผิดชอบงานสำรวจ
未指派|Unassigned|ยังไม่มอบหมาย
待勘查|Awaiting survey|รอสำรวจ
可编辑|Editable|แก้ไขได้
已锁定|Locked|ล็อกแล้ว
施工已开始，勘查资料已锁定。|Construction has started. The survey is locked.|เริ่มก่อสร้างแล้ว ข้อมูลสำรวจจึงถูกล็อก
勘查资料照片|Survey photos and documents|รูปถ่ายและเอกสารงานสำรวจ
尚未上传照片|No photos uploaded yet|ยังไม่ได้อัปโหลดรูปถ่าย
请填写站点、区域并选择勘查负责人。|Enter the site and area, and select a surveyor.|ระบุไซต์และพื้นที่ แล้วเลือกผู้รับผิดชอบงานสำรวจ
请选择启用的外勤勘查账号。|Select an active surveyor account.|เลือกบัญชีเจ้าหน้าที่สำรวจที่เปิดใช้งาน
当前角色没有这项操作权限。|Your role does not allow this action.|บทบาทของคุณไม่มีสิทธิ์ดำเนินการนี้
只能编辑本人负责且尚未开工的勘查。|You can edit surveys assigned to you before construction starts.|คุณแก้ไขได้เฉพาะงานสำรวจที่ได้รับมอบหมายก่อนเริ่มก่อสร้าง
只能更新本安装队的施工进度。|You can only update construction progress for your own team.|คุณอัปเดตความคืบหน้าได้เฉพาะงานของทีมตนเอง
请先完成勘查，再开始施工。|Complete the survey before starting construction.|โปรดสำรวจให้เสร็จก่อนเริ่มก่อสร้าง
请选择有运维作业权限的启用账号。|Select an active account with field work permissions.|เลือกบัญชีที่เปิดใช้งานและมีสิทธิ์ทำงานภาคสนาม
# Modern SaaS UI additions
总装机 {0} kWp|Total {0} kWp|รวม {0} kWp
其中 {0} 项逾期|{0} overdue|เกินกำหนด {0} รายการ
按期完成率 {0}%|{0}% completion|อัตราสำเร็จ {0}%
打开完整详情页|Open full details|เปิดหน้ารายละเอียดเต็ม
全部工单|All work orders|ใบงานทั้งหมด
工单状态分布|Work order status breakdown|สัดส่วนสถานะใบงาน
每日登记与完工趋势|Daily logged vs. completed|แนวโน้มงานเข้าและเสร็จรายวัน
按类型分布|By task type|แยกตามประเภทงาน
按阶段筛选|Filter by stage|กรองตามขั้นตอน
占比 {0}%|{0}% share|สัดส่วน {0}%
快速操作|Quick actions|การดำเนินการด่วน
新建或查看全部工单|Create or view all work orders|สร้างหรือดูใบงานทั้งหมด
今日仅此 1 项待办，已在上方聚焦展示。|Only 1 open task today, highlighted above.|มีงานค้างวันนี้ 1 รายการ ซึ่งแสดงเด่นไว้ด้านบนแล้ว
当前筛选条件：{0} 项|Filtered: {0}|{0} รายการตามตัวกรอง
已选 {0} 张工单|{0} selected|เลือก {0} รายการ
批量派工|Batch assign|มอบหมายหลายงาน
取消选择|Clear selection|ยกเลิกการเลือก
输入关键字搜索...|Search keyword...|พิมพ์คำค้นหา...
暂无匹配站点|No matching sites|ไม่พบไซต์ที่ตรงกัน
预览|Preview|ดูตัวอย่าง
详情|Details|รายละเอียด
关闭抽屉|Close panel|ปิดแผง
站点状态|Site state|สถานะไซต์
服务期进度|Service term progress|ความคืบหน้าระยะบริการ
已运行 {0}%|{0}% elapsed|ผ่านไปแล้ว {0}%
负荷率|Workload|ภาระงาน
近 7 天完工趋势|7-day completion trend|แนวโน้มงานเสร็จ 7 วัน
当日完工 {0} 项|{0} completed|เสร็จ {0} รายการ
电话报修，逆变器屏幕提示故障，需到现场排查。|Phone report: inverter screen shows a fault alert; on-site inspection required.|แจ้งซ่อมทางโทรศัพท์ หน้าจออินเวอร์เตอร์แสดงข้อผิดพลาด ต้องเข้าตรวจหน้างาน
检查组件、逆变器和接地，完成检查清单。|Inspect modules, inverter and grounding; complete the checklist.|ตรวจแผง อินเวอร์เตอร์ และการต่อลงดิน พร้อมทำรายการตรวจให้ครบ
客户反馈树荫旁组件积灰较明显。|Customer reported noticeable dust accumulation near shade trees.|ลูกค้าแจ้งว่ามีฝุ่นสะสมที่แผงใกล้ร่มไม้
已紧固端子，等待负责人验收。|Terminals tightened; awaiting supervisor acceptance.|ขันขั้วต่อแน่นแล้ว รอผู้รับผิดชอบตรวจรับ
重点检查支架和接地。|Focus on inspecting mounting brackets and grounding.|เน้นตรวจโครงยึดและการต่อลงดิน
电话反馈傍晚偶尔停机，现场确认告警记录。|Reported occasional evening shutdowns; check alert logs on site.|แจ้งทางโทรศัพท์ว่าเครื่องหยุดช่วงเย็นเป็นบางครั้ง ตรวจบันทึกแจ้งเตือนที่หน้างาน
雨季后检查地面支架。|Post-rainy-season inspection of ground mounting structures.|ตรวจโครงยึดภาคพื้นดินหลังฤดูฝน
检查组件外观及配电箱。|Inspect panel appearance and distribution box.|ตรวจสภาพแผงและตู้จ่ายไฟ
等待替换件到货后继续。|Waiting for replacement parts delivery before resuming.|รออะไหล่มาถึงแล้วดำเนินการต่อ
上午到场。|Arrive on site in the morning.|เข้าหน้างานช่วงเช้า
请完成所有检查项的确认。|Please confirm all inspection checklist items.|โปรดยืนยันรายการตรวจสอบให้ครบทุกรายการ
完工比例 {0}%|{0}% completed|สัดส่วนเสร็จสิ้น {0}%
合同起算|Contract start|เริ่มตามสัญญา
剩余 {0} 年 {1} 个月|{0}y {1}m left|เหลือ {0} ปี {1} เดือน
剩余 {0} 年|{0}y left|เหลือ {0} ปี
剩余 {0} 个月|{0}m left|เหลือ {0} เดือน
查看原图|View full size|ดูภาพขนาดเต็ม
上传照片|Upload photo|อัปโหลดรูป
替换照片|Replace photo|เปลี่ยนรูป
删除照片|Remove photo|ลบรูป
{0} 张照片|{0} photos|{0} รูป
工序进度|Stage progress|ความคืบหน้าขั้นตอน
最近进货|Latest receipt|รับเข้าล่าสุด
物料型号总数|Material SKUs|รุ่นวัสดุทั้งหมด
今日计划安装户数|Planned installs today|นัดติดตั้งวันนี้
今日待发料户数|Pending material issues|รอเบิกวัสดุวันนี้
勘查与施工全景|Construction pipeline overview|ภาพรวมสำรวจและติดตั้ง
7 年运维全景|7-Year O&M term health|ภาพรวมระยะบริการ 7 ปี
现场留档照片|Field documentation photos|รูปถ่ายหลักฐานหน้างาน
原草稿来自旧版本，请重新确认下方检查项。|Draft was saved in an earlier version. Please re-confirm the inspection checklist below.|ฉบับร่างมาจากเวอร์ชันก่อนหน้า โปรดยืนยันรายการตรวจด้านล่างอีกครั้ง
当前批次已失效，没有待发料住户。|This batch is no longer pending issue.|รายการเบิกชุดนี้เปลี่ยนสถานะแล้ว ไม่มีครัวเรือนรอเบิก
全流程照片画廊|Full-workflow photo gallery|แกลเลอรีรูปถ่ายตลอดกระบวนการ
点击照片查看大图|Click photo to enlarge|คลิกรูปเพื่อขยายดู
全部照片|All photos|รูปทั้งหมด
按安装大队汇总|Summary by installation team|สรุปตามทีมติดตั้ง
拍照 / 上传|Photo / upload|ถ่ายรูป / อัปโหลด
运维剩余时间|Remaining O&M term|เวลาบริการคงเหลือ
未上传|Not uploaded|ยังไม่อัปโหลด
已上传|Uploaded|อัปโหลดแล้ว
低库存预警型号|Low-stock SKUs|รุ่นสต็อกต่ำ
库存台账在管型号|Active catalog SKUs|รุ่นในคลังทั้งหมด
{0} 户已发料|{0} households issued|เบิกแล้ว {0} ครัวเรือน
{0} 户施工建档 · {1} 户已留存现场照片|{0} projects · {1} with field photos|{0} โครงการ · {1} มีรูปถ่ายหน้างาน
{0} 个在管站点服务期分布|{0} active sites by O&M term|สัดส่วนระยะบริการ {0} ไซต์ที่ดูแล
7 年运维期|7-Year O&M Term|ระยะบริการ 7 ปี
全部|All|ทั้งหมด
演示样图|Sample photo|ภาพตัวอย่าง
上传工序照片|Upload task photo|อัปโหลดรูปขั้นตอน
工序资料与对应照片|Sub-tasks & bound photos|รายการงานและรูปถ่าย
补充现场照片|Additional stage photos|รูปถ่ายหน้างานเพิ่มเติม
正在压缩并上传照片，请稍候...|Compressing and uploading photos...|กำลังบีบอัดและอัปโหลดรูปถ่าย...
已确认无图|Confirmed (no photo)|ยืนยันแล้ว (ไม่มีรูป)
未完成|Pending|รอดำเนินการ
系统管理|System|ระบบ
账号管理|Accounts|จัดการบัญชี
修改我的密码|Change password|เปลี่ยนรหัสผ่าน
修改密码|Change password|เปลี่ยนรหัสผ่าน
新建账号|New account|สร้างบัญชีใหม่
新建平台账号|New platform account|สร้างบัญชีใหม่
登录账号|Username|ชื่อผู้ใช้
姓名 / 显示名称|Display name|ชื่อที่แสดง
角色|Role|บทบาท
所属安装大队|Installation team|ทีมติดตั้ง
所属大队|Team|ทีม
状态|Status|สถานะ
创建时间|Created|วันที่สร้าง
管理员|Admin|ผู้ดูแลระบบ
调度员|Dispatcher|ผู้จ่ายงาน
现场工程|Field Engineer|วิศวกรภาคสนาม
全部角色|All roles|ทุกบทบาท
启用中|Active|ใช้งานอยู่
已停用|Disabled|ปิดใช้งาน
平台账号总数|Total accounts|บัญชีทั้งหมด
现场工程账号|Field accounts|บัญชีภาคสนาม
编辑 / 重置密码|Edit / Reset|แก้ไข / รีเซ็ตรหัส
启用|Enable|เปิดใช้งาน
停用|Disable|ปิดใช้งาน
删除账号|Delete account|ลบบัญชี
确认删除|Confirm delete|ยืนยันการลบ
创建账号|Create account|สร้างบัญชี
不限|Any|ไม่จำกัด
启用该账号|Account active|เปิดใช้งานบัญชีนี้
初始密码（至少 8 位）|Initial password (8+ chars)|รหัสผ่านเริ่มต้น (อย่างน้อย 8 ตัว)
重置密码（留空则保持原密码）|Reset password (leave blank to keep)|รีเซ็ตรหัสผ่าน (เว้นว่างหากไม่เปลี่ยน)
云端已同步|Synced|ซิงก์แล้ว
正在同步|Syncing|กำลังซิงก์
冲突已合并|Conflict merged|รวมข้อมูลขัดแย้งแล้ว
离线缓存|Offline cache|แคชออฟไลน์
点击立即同步云端数据|Click to sync now|คลิกเพื่อซิงก์ทันที
当前密码|Current password|รหัสผ่านปัจจุบัน
新密码（至少 8 位）|New password (8+ chars)|รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)
确认新密码|Confirm new password|ยืนยันรหัสผ่านใหม่
确认修改|Update password|อัปเดตรหัสผ่าน
刷新|Refresh|รีเฟรช
并网提交凭证|Grid application proof|หลักฐานยื่นขอเชื่อมสาย
并网审核通过凭证|Grid approval proof|หลักฐานอนุมัติเชื่อมสาย
前期勘查资料|Pre-construction survey documents|เอกสารสำรวจก่อนติดตั้ง
历史指派人|Historical assignee|ผู้รับผิดชอบเดิม
历史负责人|Historical owner|ผู้ดูแลเดิม
当前账号为普通成员权限，仅可查看本人信息并修改登录密码。|Standard member view: inspect your own account and update your password.|สิทธิ์สมาชิกทั่วไป: ดูข้อมูลตนเองและเปลี่ยนรหัสผ่านได้เท่านั้น

# Warehouse Excel
结束日期|End date|วันที่สิ้นสุด
业务日期|Business date|วันที่ทำรายการ
流水类型|Movement type|ประเภทการเคลื่อนไหว
流水编号|Movement ID|เลขที่รายการ
登记时间（泰国）|Recorded at (Thailand)|เวลาบันทึก (ไทย)
出入库单据|Stock transactions|เอกสารรับเข้าและเบิกออก
物料流水明细|Stock movement lines|รายละเอียดการเคลื่อนไหววัสดุ
按物料汇总|Totals by material|สรุปตามวัสดุ
库存变动|Net stock change|การเปลี่ยนแปลงสุทธิ
期初入账|Posted opening stock|ยอดยกมาที่บันทึก
库存快照日期|Stock snapshot date|วันที่บันทึกยอดคงเหลือ
待补数量|Reorder quantity|จำนวนที่ต้องเติม
最近进货日期|Latest receipt date|วันที่รับเข้าล่าสุด
最近进货数量|Latest receipt quantity|จำนวนรับเข้าล่าสุด
备货清单|Picking list|รายการจัดเตรียมวัสดุ
安装套件|Installation kit|ชุดติดตั้ง
缺货数量|Shortfall quantity|จำนวนที่ขาด
当前 {0} 笔流水，导出沿用此筛选。|{0} movements. Export uses these filters.|{0} รายการ การส่งออกจะใช้ตัวกรองนี้
结束日期须等于或晚于开始日期。|The end date must be on or after the start date.|วันที่สิ้นสุดต้องตรงกับหรือหลังวันที่เริ่ม
没有符合筛选条件的库存流水。|No stock movements match the filters.|ไม่พบรายการเคลื่อนไหวที่ตรงกับตัวกรอง
正在导出…|Exporting…|กำลังส่งออก…
无法下载 Excel 文件。|Could not download the Excel file.|ดาวน์โหลดไฟล์ Excel ไม่สำเร็จ
导入进货|Import receipts|นำเข้ารายการรับเข้า
批量导入进货|Batch import receipts|นำเข้ารายการรับเข้าหลายรายการ
进货导入模板|Stock receipt template|แม่แบบนำเข้ารายการรับเข้า
填写进货|Receipt entry|กรอกรายการรับเข้า
物料编码参考|Material code reference|รายการอ้างอิงรหัสวัสดุ
下载进货模板|Download template|ดาวน์โหลดแม่แบบ
选择进货 Excel|Choose receipt workbook|เลือกไฟล์ Excel รายการรับเข้า
仅 .xlsx，最多 500 行，2 MB 以内。|.xlsx only, up to 500 rows and 2 MB.|เฉพาะ .xlsx ไม่เกิน 500 แถวและ 2 MB
填写已有物料的进货日期和数量。确认后逐行生成入库流水，历史库存流水会保留。|Enter the receipt date and quantity for existing materials. Confirm to record a stock receipt for each row.|กรอกวันที่และจำนวนรับเข้าของวัสดุที่มีอยู่ ยืนยันเพื่อบันทึกการรับเข้าทีละแถว
正在读取 Excel…|Reading Excel…|กำลังอ่าน Excel…
正在入库…|Recording receipts…|กำลังบันทึกรายการรับเข้า…
确认导入|Confirm import|ยืนยันการนำเข้า
待入库 {0} 条|{0} receipts to record|รอบันทึกรับเข้า {0} รายการ
已导入 {0} 条进货记录。|Imported {0} stock receipts.|นำเข้ารายการรับเข้าแล้ว {0} รายการ
该批进货已入库，未重复记账。|This batch has already been recorded.|บันทึกรับเข้าสำหรับชุดนี้แล้ว
无法读取 Excel 文件。|Could not read the Excel file.|อ่านไฟล์ Excel ไม่สำเร็จ
请选择 2 MB 以内的 .xlsx 文件。|Choose an .xlsx file no larger than 2 MB.|เลือกไฟล์ .xlsx ขนาดไม่เกิน 2 MB
请使用进货导入模板。|Use the stock receipt template.|โปรดใช้แม่แบบนำเข้ารายการรับเข้า
每次可导入 1 至 500 行进货明细。|Import 1 to 500 receipt rows at a time.|นำเข้ารายการรับเข้าได้ครั้งละ 1 ถึง 500 แถว
请将公式或错误单元格替换为实际值。|Replace formulas or error cells with values.|แทนสูตรหรือเซลล์ที่ผิดพลาดด้วยค่าจริง
物料编码不存在，请核对编码参考。|Unknown material code. Check the code reference.|ไม่พบรหัสวัสดุ โปรดตรวจสอบรายการอ้างอิง
进货日期须为有效日期且不能晚于今天。|Enter a valid receipt date on or before today.|กรอกวันที่รับเข้าที่ถูกต้องและไม่เกินวันนี้
进货数量须为 1 至 1,000,000 的整数。|Received quantity must be a whole number from 1 to 1,000,000.|จำนวนรับเข้าต้องเป็นจำนวนเต็มตั้งแต่ 1 ถึง 1,000,000
备注不能超过 400 个字符。|Notes must be 400 characters or fewer.|หมายเหตุต้องไม่เกิน 400 อักขระ
`;

interface PatternEntry {
  pattern: RegExp;
  slots: number[];
  en: string;
  th: string;
  specificity: number;
}

const localeEntries = new Map<string, { en: string; th: string }>();
const localePatterns: PatternEntry[] = [];

for (const line of (rawDictionary + "\n" + extraDictionary).trim().split("\n")) {
  if (!line.trim() || line.startsWith("#")) continue;
  const parts = line.split("|");
  if (parts.length < 3) continue;
  const [key, en, th] = parts;
  if (key.includes("{") && /\{\d\}/.test(key)) {
    const safe = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp("^" + safe.replace(/\\\{(\d)\\\}/g, "(.+?)") + "$");
    const slots = [...key.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
    const specificity = key.replace(/\{\d\}/g, "").length;
    localePatterns.push({ pattern, slots, en, th, specificity });
  } else {
    localeEntries.set(key, { en, th });
  }
}
localePatterns.sort((a, b) => b.specificity - a.specificity);

export function translate(value: string, lang: Language): string {
  if (lang === "zh-CN" || typeof value !== "string" || !/[\u3400-\u9fff]/u.test(value)) {
    return value;
  }
  const key = value.trim();
  let translation = localeEntries.get(key)?.[lang];
  if (!translation) {
    for (const entry of localePatterns) {
      const template = entry[lang];
      const match = key.match(entry.pattern);
      if (match && template) {
        const args: string[] = [];
        entry.slots.forEach((slot, index) => {
          args[slot] = translate(match[index + 1], lang);
        });
        translation = template.replace(/\{(\d)\}/g, (token, slot) => args[Number(slot)] ?? token);
        break;
      }
    }
  }
  if (!translation && key.includes(" · ")) {
    translation = key
      .split(" · ")
      .map((part) => translate(part, lang))
      .join(" · ");
  }
  return translation ? value.replace(key, () => translation) : value;
}

const languageKey = "rixun-language";

function readInitialLanguage(): Language {
  try {
    const saved =
      localStorage.getItem(languageKey) ||
      document.querySelector('meta[name="solar-language"]')?.getAttribute("content");
    if (saved && Object.hasOwn(locales, saved)) return saved as Language;
  } catch {
    // ignore storage failures
  }
  return "zh-CN";
}

interface I18nContextValue {
  lang: Language;
  setLang: (next: Language) => void;
  t: (text: string, ...args: (string | number)[]) => string;
  fmt: (value: number) => string;
  visitDate: () => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ phonePage: boolean; children: React.ReactNode }> = ({
  phonePage,
  children,
}) => {
  const [lang, setLangState] = useState<Language>(readInitialLanguage);

  const setLang = (next: Language) => {
    if (!Object.hasOwn(locales, next) || next === lang) return;
    setLangState(next);
    try {
      localStorage.setItem(languageKey, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = phonePage
      ? `${translate("移动工作台", lang)} · ${translate("日巡", lang)}`
      : locales[lang].title;
  }, [lang, phonePage]);

  const value = useMemo<I18nContextValue>(() => {
    const t = (text: string, ...args: (string | number)[]) => {
      const filled = args.length
        ? text.replace(/\{(\d+)\}/g, (token, idx) =>
            args[Number(idx)] !== undefined ? String(args[Number(idx)]) : token
          )
        : text;
      return translate(filled, lang);
    };
    const fmt = (num: number) => new Intl.NumberFormat(lang).format(num);
    const visitDate = () =>
      new Intl.DateTimeFormat(lang, {
        timeZone: thailand,
        month: "long",
        day: "numeric",
        weekday: "long",
      }).format(new Date());
    return { lang, setLang, t, fmt, visitDate };
  }, [lang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within I18nProvider");
  return ctx;
}
