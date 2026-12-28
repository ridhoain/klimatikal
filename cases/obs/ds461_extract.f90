! Extract land SYNOP subsets inside a lat/lon box from an NCEP GDAS adpsfc BUFR dump (NCAR GDEX ds461.0).
!
!   ds461_extract <dump.bufr> <south> <north> <west> <east>
!
! Writes one CSV line per subset to stdout:
!   msgtype,wmob,wmos,lat,lon,year,month,day,hour,minute,inpc,tp01,tp03,tp06,tp12,tp24,tmdb
! Missing values are empty. TPxx are precipitation totals over the past xx hours in kg m-2 (mm).
! INPC is the SYNOP precipitation indicator iR (1 to 4; 3 = no precipitation, amount omitted; 4 = not observed).
! Each TPxx is the first non-missing occurrence in the subset (read with ufbrep, so replication does not matter).
! Build: gfortran -O2 ds461_extract.f90 -L<NCEPLIBS-bufr>/lib -lbufr_4 -o ds461_extract
program ds461_extract
  implicit none
  integer, parameter :: lun = 11
  character(len=256) :: path, arg
  character(len=8) :: subset
  integer :: idate, iret, i, k, n
  real(8) :: hdr(11), rep(1, 20), s, nn, w, e, bmiss, getbmiss
  real(8) :: tp(5)
  character(len=4), parameter :: tpm(5) = (/'TP01', 'TP03', 'TP06', 'TP12', 'TP24'/)
  integer, external :: ireadmg, ireadsb
  call get_command_argument(1, path)
  call get_command_argument(2, arg); read (arg, *) s
  call get_command_argument(3, arg); read (arg, *) nn
  call get_command_argument(4, arg); read (arg, *) w
  call get_command_argument(5, arg); read (arg, *) e
  open (lun, file=trim(path), form='unformatted', access='stream', status='old')
  call openbf(lun, 'IN', lun)
  call datelen(10)
  bmiss = getbmiss()
  do while (ireadmg(lun, subset, idate) == 0)
    if (subset /= 'NC000001' .and. subset /= 'NC000101') cycle
    do while (ireadsb(lun) == 0)
      call ufbint(lun, hdr, 11, 1, iret, 'WMOB WMOS CLAT CLON YEAR MNTH DAYS HOUR MINU INPC TMDB')
      if (iret < 1) cycle
      if (hdr(3) >= bmiss .or. hdr(4) >= bmiss) then
        call ufbint(lun, hdr(3:4), 2, 1, iret, 'CLATH CLONH')
        if (iret < 1 .or. hdr(3) >= bmiss) cycle
      end if
      if (hdr(3) < s .or. hdr(3) > nn .or. hdr(4) < w .or. hdr(4) > e) cycle
      do k = 1, 5
        tp(k) = bmiss
        call ufbrep(lun, rep, 1, 20, n, tpm(k))
        do i = 1, n
          if (rep(1, i) < bmiss) then
            tp(k) = rep(1, i)
            exit
          end if
        end do
      end do
      write (*, '(a)') trim(subset)//','//f(hdr(1), 0)//','//f(hdr(2), 0)//','//f(hdr(3), 3)//','//f(hdr(4), 3)//',' &
        //f(hdr(5), 0)//','//f(hdr(6), 0)//','//f(hdr(7), 0)//','//f(hdr(8), 0)//','//f(hdr(9), 0)//','//f(hdr(10), 0)//',' &
        //f(tp(1), 1)//','//f(tp(2), 1)//','//f(tp(3), 1)//','//f(tp(4), 1)//','//f(tp(5), 1)//','//f(hdr(11), 2)
    end do
  end do
  call closbf(lun)
contains
  function f(v, nd) result(out)
    real(8), intent(in) :: v
    integer, intent(in) :: nd
    character(len=:), allocatable :: out
    character(len=32) :: buf
    if (v >= bmiss) then
      out = ''
    else
      if (nd == 0) then
        write (buf, '(i0)') nint(v)
      else
        write (buf, '(f0.' // achar(48 + nd) // ')') v
      end if
      out = trim(adjustl(buf))
      if (out(1:1) == '.') out = '0' // out
      if (len(out) > 1) then
        if (out(1:2) == '-.') out = '-0' // out(2:)
      end if
    end if
  end function f
end program ds461_extract
